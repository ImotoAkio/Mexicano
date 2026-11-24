import { getDbPool, invalidateDbCache, parseManutencaoRow } from './server-db';
import { doesOSBlockBoat } from './src/utils/boatUtils';
import { evaluateApprovalQuorum, getEligibleVotersForOS, ApprovalQuorumEvaluation } from './src/utils/maintenanceApproval';
import { AprovacaoCotistaItem, Manutencao, ManutencaoTimelineItem } from './src/types';

export class ApprovalHttpError extends Error {
  statusCode: number;
  constructor(statusCode: number, message: string) {
    super(message);
    this.statusCode = statusCode;
    this.name = 'ApprovalHttpError';
  }
}

export interface ApplyVoteParams {
  osId: string;
  clienteId: string;
  clienteNome: string;
  decisao: 'aprovado' | 'reprovado';
  comentario?: string;
  canal: 'portal' | 'manual';
  actorName: string;
  targetStageOnQuorum?: 'em_execucao' | 'aguardando_peca';
  allowAdminOverride?: boolean;
}

export interface ApplyVoteResult {
  os: Manutencao;
  quorum: ApprovalQuorumEvaluation;
  autoApproved: boolean;
}

export async function applyVoteToOS(params: ApplyVoteParams): Promise<ApplyVoteResult> {
  const pool = getDbPool();
  if (!pool) {
    throw new ApprovalHttpError(500, 'Banco de dados offline.');
  }

  const {
    osId,
    clienteId,
    clienteNome,
    decisao,
    comentario,
    canal,
    actorName,
    targetStageOnQuorum = 'em_execucao',
    allowAdminOverride = false,
  } = params;

  if (!osId || !clienteId) {
    throw new ApprovalHttpError(400, 'Parâmetros de votação inválidos.');
  }
  if (decisao !== 'aprovado' && decisao !== 'reprovado') {
    throw new ApprovalHttpError(400, 'Decisão inválida. Informe aprovado ou reprovado.');
  }

  const connection = await pool.getConnection();
  try {
    await connection.beginTransaction();

    const [osRows]: any = await connection.query(
      'SELECT * FROM Manutencoes WHERE id = ? FOR UPDATE',
      [osId]
    );
    if (!Array.isArray(osRows) || osRows.length === 0) {
      throw new ApprovalHttpError(404, 'Ordem de Serviço não encontrada.');
    }

    const os = parseManutencaoRow(osRows[0]) as Manutencao;
    if (os.status !== 'aguardando_aprovacao') {
      throw new ApprovalHttpError(
        400,
        `Esta Ordem de Serviço não está mais em fase de aprovação (status atual: ${os.status}).`
      );
    }

    const [boatRows]: any = await connection.query(
      'SELECT id, donos, numero, nome FROM Embarcacoes WHERE id = ? LIMIT 1',
      [os.embarcacaoId]
    );
    const boatRow = Array.isArray(boatRows) && boatRows.length > 0 ? boatRows[0] : null;
    let boatDonos: string[] = [];
    if (boatRow?.donos) {
      try {
        const parsed = typeof boatRow.donos === 'string' ? JSON.parse(boatRow.donos) : boatRow.donos;
        if (Array.isArray(parsed)) boatDonos = parsed.filter(Boolean);
      } catch {}
    }

    const eligibleVoterIds = getEligibleVotersForOS(os, boatDonos);
    if (!allowAdminOverride && !eligibleVoterIds.includes(clienteId)) {
      throw new ApprovalHttpError(
        403,
        'Você não está listado como votante elegível para esta Ordem de Serviço.'
      );
    }

    const nowIso = new Date().toISOString();
    const cleanComment = comentario ? String(comentario).trim().slice(0, 400) : '';
    const existingVotes: AprovacaoCotistaItem[] = Array.isArray(os.aprovacoesCotistas)
      ? os.aprovacoesCotistas.filter(Boolean)
      : [];

    const newVote: AprovacaoCotistaItem = {
      clienteId,
      clienteNome: clienteNome || 'Cotista',
      decisao,
      ...(cleanComment ? { comentario: cleanComment } : {}),
      canal,
      data: nowIso,
    };

    const nextVotes: AprovacaoCotistaItem[] = [
      ...existingVotes.filter(v => v.clienteId !== clienteId),
      newVote,
    ];

    const existingTimeline: ManutencaoTimelineItem[] = Array.isArray(os.timeline)
      ? os.timeline.filter(Boolean)
      : [];

    const voteLabel = decisao === 'aprovado' ? 'aprovou' : 'reprovou';
    const canalLabel = canal === 'portal' ? 'Portal' : 'Manual';
    const voteTimelineEntry: ManutencaoTimelineItem = {
      id: `tl_vote_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
      tipo: 'aprovacao',
      autor: actorName || clienteNome || 'Cotista',
      visivelCliente: true,
      data: nowIso,
      mensagem: `${clienteNome || 'Cotista'} ${voteLabel} o orçamento (${canalLabel})${cleanComment ? ` — "${cleanComment}"` : ''}.`,
    };

    const effectivePoolForQuorum =
      eligibleVoterIds.includes(clienteId) || !allowAdminOverride
        ? eligibleVoterIds
        : [...eligibleVoterIds, clienteId];

    const quorum = evaluateApprovalQuorum(
      { ...os, aprovacoesCotistas: nextVotes },
      effectivePoolForQuorum
    );

    const nextTimeline: ManutencaoTimelineItem[] = [...existingTimeline, voteTimelineEntry];
    let nextStatus: Manutencao['status'] = os.status;
    let nextDataAprovacao = os.dataAprovacao || null;
    let nextDataInicioServico = os.dataInicioServico || null;
    let nextOrcamentoStatus = os.orcamentoStatus || 'enviado';
    let nextOrcamentoAprovado = os.orcamentoAprovado ? 1 : 0;
    let nextAprovadoPor = os.aprovadoPor || null;
    let nextDataInicioBloqueio = os.dataInicioBloqueio || null;
    let nextDataFimBloqueio = os.dataFimBloqueio || null;

    if (quorum.reachedApprovalQuorum) {
      nextStatus = targetStageOnQuorum === 'aguardando_peca' ? 'aguardando_peca' : 'em_execucao';
      nextDataAprovacao = nowIso;
      if (nextStatus === 'em_execucao' && !nextDataInicioServico) {
        nextDataInicioServico = nowIso;
      }
      nextOrcamentoStatus = 'aprovado';
      nextOrcamentoAprovado = 1;
      nextAprovadoPor = `Quórum (${quorum.approvedCount}/${quorum.quorumRequired})`;

      nextTimeline.push({
        id: `tl_quorum_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
        tipo: 'status',
        autor: 'Sistema',
        visivelCliente: true,
        data: nowIso,
        mensagem: `Quórum de aprovação atingido (${quorum.approvedCount}/${quorum.quorumRequired}). Serviço autorizado (${nextStatus === 'aguardando_peca' ? 'Aguardando Peça' : 'Em Execução'}).`,
      });

      if (doesOSBlockBoat({ status: nextStatus, modoBloqueio: os.modoBloqueio })) {
        if (!nextDataInicioBloqueio) {
          nextDataInicioBloqueio = nowIso;
        }
        nextDataFimBloqueio = null;
        const forecastRaw = String(os.prazoEntrega || os.previsaoTermino || '').trim().slice(0, 10);
        const forecastDate = /^\d{4}-\d{2}-\d{2}$/.test(forecastRaw) ? forecastRaw : null;
        await connection.query(
          'UPDATE Embarcacoes SET emManutencao = 1, dataAlteracaoStatus = COALESCE(dataAlteracaoStatus, ?), previsaoLiberacao = COALESCE(?, previsaoLiberacao) WHERE id = ?',
          [nowIso, forecastDate, os.embarcacaoId]
        );
      }
    }

    await connection.query(
      `UPDATE Manutencoes
       SET status = ?,
           aprovacoesCotistas = ?,
           timeline = ?,
           dataAprovacao = ?,
           dataInicioServico = ?,
           orcamentoStatus = ?,
           orcamentoAprovado = ?,
           aprovadoPor = ?,
           dataInicioBloqueio = ?,
           dataFimBloqueio = ?
       WHERE id = ?`,
      [
        nextStatus,
        JSON.stringify(nextVotes),
        JSON.stringify(nextTimeline),
        nextDataAprovacao,
        nextDataInicioServico,
        nextOrcamentoStatus,
        nextOrcamentoAprovado,
        nextAprovadoPor,
        nextDataInicioBloqueio,
        nextDataFimBloqueio,
        osId,
      ]
    );

    const [updatedRows]: any = await connection.query(
      'SELECT * FROM Manutencoes WHERE id = ? LIMIT 1',
      [osId]
    );
    await connection.commit();
    invalidateDbCache();

    const updatedOS = parseManutencaoRow(updatedRows[0]) as Manutencao;
    return {
      os: updatedOS,
      quorum,
      autoApproved: quorum.reachedApprovalQuorum,
    };
  } catch (err) {
    await connection.rollback().catch(() => {});
    throw err;
  } finally {
    connection.release();
  }
}
