import { AprovacaoCotistaItem, Manutencao } from '../types';
import { isAdministradoraClient } from './boatUtils';

export interface ApprovalQuorumEvaluation {
  votes: AprovacaoCotistaItem[];
  approvedVotes: AprovacaoCotistaItem[];
  rejectedVotes: AprovacaoCotistaItem[];
  approvedCount: number;
  rejectedCount: number;
  totalVotes: number;
  eligibleCount: number;
  quorumRequired: number;
  remainingToApprove: number;
  reachedApprovalQuorum: boolean;
  impossibleToReachQuorum: boolean;
}

export interface PerQuotaEstimate {
  total: number;
  quotasCount: number;
  perQuota: number;
}

export function getEligibleVotersForOS(
  os?: Partial<Manutencao> | null,
  boatDonos: string[] = []
): string[] {
  if (!os) return [];
  if (os.modalidadeCobranca === 'garantia_sem_custo') return [];

  if (os.modalidadeCobranca === 'dano_individual') {
    const resp = os.clienteResponsavelDanoId?.trim();
    if (resp && !isAdministradoraClient(resp)) return [resp];
    const fromSelected = (os.cotistasSelecionados || []).find(id => id && !isAdministradoraClient(id));
    if (fromSelected) return [fromSelected];
    const fromDonos = (boatDonos || []).find(id => id && !isAdministradoraClient(id));
    return fromDonos ? [fromDonos] : [];
  }

  const basePool = Array.isArray(os.cotistasSelecionados) && os.cotistasSelecionados.length > 0
    ? os.cotistasSelecionados
    : boatDonos;

  const seen = new Set<string>();
  const result: string[] = [];
  for (const id of basePool || []) {
    if (!id || typeof id !== 'string') continue;
    const clean = id.trim();
    if (!clean || isAdministradoraClient(clean) || seen.has(clean)) continue;
    seen.add(clean);
    result.push(clean);
  }
  return result;
}

export function getEffectiveQuorum(
  os?: Partial<Manutencao> | null,
  eligibleCount: number = 0
): number {
  if (!os) return 1;
  if (os.modalidadeCobranca === 'garantia_sem_custo') return 0;
  if (os.modalidadeCobranca === 'dano_individual') return 1;
  const requested = Number(os.quorumMinimoAprovacao) || 3;
  return Math.max(1, Math.min(requested, Math.max(eligibleCount, 1)));
}

export function evaluateApprovalQuorum(
  os?: Partial<Manutencao> | null,
  eligibleVoterIds: string[] = []
): ApprovalQuorumEvaluation {
  const rawVotes = Array.isArray(os?.aprovacoesCotistas) ? os!.aprovacoesCotistas : [];
  const eligibleSet = eligibleVoterIds.length > 0 ? new Set(eligibleVoterIds) : null;

  // Deduplica por clienteId preservando o voto mais recente no array
  const voteMap = new Map<string, AprovacaoCotistaItem>();
  for (const v of rawVotes) {
    if (!v || !v.clienteId) continue;
    if (eligibleSet && !eligibleSet.has(v.clienteId)) continue;
    voteMap.set(v.clienteId, v);
  }

  const votes = Array.from(voteMap.values());
  const approvedVotes = votes.filter(v => v.decisao === 'aprovado');
  const rejectedVotes = votes.filter(v => v.decisao === 'reprovado');
  const approvedCount = approvedVotes.length;
  const rejectedCount = rejectedVotes.length;
  const eligibleCount = eligibleVoterIds.length;
  const quorumRequired = getEffectiveQuorum(os, eligibleCount);
  const remainingToApprove = Math.max(0, quorumRequired - approvedCount);
  const reachedApprovalQuorum = quorumRequired > 0 && approvedCount >= quorumRequired;
  const impossibleToReachQuorum =
    eligibleCount > 0 &&
    quorumRequired > 0 &&
    (eligibleCount - rejectedCount) < quorumRequired;

  return {
    votes,
    approvedVotes,
    rejectedVotes,
    approvedCount,
    rejectedCount,
    totalVotes: votes.length,
    eligibleCount,
    quorumRequired,
    remainingToApprove,
    reachedApprovalQuorum,
    impossibleToReachQuorum,
  };
}

export function getPerQuotaEstimate(
  os?: Partial<Manutencao> | null,
  boatDonos: string[] = []
): PerQuotaEstimate {
  const total = Number(os?.valorRepassado) || Number(os?.orcamento) || 0;
  if (!os || os.modalidadeCobranca === 'garantia_sem_custo') {
    return { total: 0, quotasCount: 0, perQuota: 0 };
  }
  if (os.modalidadeCobranca === 'dano_individual') {
    return { total, quotasCount: 1, perQuota: total };
  }

  const selectedCount = Array.isArray(os.cotistasSelecionados) ? os.cotistasSelecionados.filter(Boolean).length : 0;
  const defaultCount = (boatDonos || []).filter(id => id && !isAdministradoraClient(id)).length;
  const quotasCount = selectedCount > 0 ? selectedCount : Math.max(defaultCount, 1);

  return {
    total,
    quotasCount,
    perQuota: quotasCount > 0 ? total / quotasCount : 0,
  };
}
