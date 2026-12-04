import { db } from './client';
import type { LeagueRankedQueue } from '../domain/league-queues';

export interface LpReconciliationQueueItem {
  eventParticipantId: number;
  queueType: LeagueRankedQueue;
  attemptCount: number;
  nextAttemptAt: string;
  lastAttemptAt: string | null;
  lastError: string | null;
  lockedUntil: string | null;
  createdAt: string;
  updatedAt: string;
}
interface LpRankObservation {
  id: number;
  eventParticipantId: number;
  rankScore: number;
  observedAt: string;
  source: 'profile_refresh' | 'provider_history';
}
export interface LpProviderHistoryObservation {
  rankScore: number;
  observedAt: Date;
}
interface LpReconciliationMatch {
  id: number;
  providerMatchId: string;
  gameCreatedAt: string;
  durationSeconds: number | null;
  result: 'WIN' | 'LOSE';
  lpDeltaStatus: 'pending' | 'unknown';
}
export interface LpReconciliationContext {
  eventParticipantId: number;
  eventId: number;
  queueType: LeagueRankedQueue;
  eventStatus: 'draft' | 'scheduled' | 'active' | 'ended';
  playerId: number;
  gameName: string;
  tagLine: string;
  region: string;
  startRankScore: number;
  leftRankScore: number;
  rightRankScore: number | null;
  rightBoundaryAt: string | null;
  unresolvedBlockSynchronized: boolean;
  rankObservations: LpRankObservation[];
  unresolvedMatches: LpReconciliationMatch[];
}
interface LpReconciliationResolution {
  providerMatchId: string;
  lpDelta: number;
  rankScoreAfter: number;
  observationId?: number;
  isRemake?: boolean;
  isProtectedZeroLpLoss?: boolean;
}
export interface ApplyLpReconciliationRequest {
  eventParticipantId: number;
  queueType?: LeagueRankedQueue;
  attemptCount: number;
  expectedLeftRankScore: number;
  expectedRightRankScore: number | null;
  expectedRightBoundaryAt: string | null;
  resolutions: LpReconciliationResolution[];
}
export interface ApplyLpReconciliationResult {
  applied: boolean;
  resolvedMatches: number;
  remainingUnresolved: boolean;
  reason: string | null;
}
interface ReconciliationApplyParticipantRow {
  start_rank_score: number | null;
  end_rank_score: number | null;
  event_status: 'draft' | 'scheduled' | 'active' | 'ended';
  event_ends_at: Date | null;
}
interface ReconciliationApplyMatchRow {
  id: string;
  provider_match_id: string;
  game_created_at: Date;
  result: 'WIN' | 'LOSE';
  lp_delta: number | null;
  rank_score_after: number | null;
  lp_delta_status: 'pending' | 'resolved' | 'unknown';
  is_sync_anchor: boolean;
}
interface ReconciliationApplyClaimRow {
  attempt_count: number;
  lease_active: boolean;
}
interface LpRankObservationRow {
  id: string;
  event_participant_id: string;
  rank_score: number;
  observed_at: Date;
  source: 'profile_refresh' | 'provider_history';
}
interface LpReconciliationQueueRow {
  event_participant_id: string;
  queue_type: LeagueRankedQueue;
  attempt_count: number;
  next_attempt_at: Date;
  last_attempt_at: Date | null;
  last_error: string | null;
  locked_until: Date | null;
  created_at: Date;
  updated_at: Date;
}
interface ReconciliationParticipantRow {
  event_participant_id: string;
  event_id: string;
  event_status: 'draft' | 'scheduled' | 'active' | 'ended';
  event_ends_at: Date | null;
  player_id: string;
  game_name: string;
  tag_line: string;
  region: string;
  start_rank_score: number;
  end_rank_score: number | null;
}
interface ReconciliationMatchRow {
  id: string;
  provider_match_id: string;
  game_created_at: Date;
  duration_seconds: number | null;
  result: 'WIN' | 'LOSE';
  lp_delta_status: 'pending' | 'unknown';
}
interface ReconciliationAnchorRow {
  id: string;
  game_created_at: Date;
  lp_delta: number | null;
  rank_score_after: number | null;
}

function mapQueueItem(row: LpReconciliationQueueRow): LpReconciliationQueueItem {
  return {
    eventParticipantId: Number(row.event_participant_id),
    queueType: row.queue_type,
    attemptCount: row.attempt_count,
    nextAttemptAt: row.next_attempt_at.toISOString(),
    lastAttemptAt: row.last_attempt_at?.toISOString() ?? null,
    lastError: row.last_error,
    lockedUntil: row.locked_until?.toISOString() ?? null,
    createdAt: row.created_at.toISOString(),
    updatedAt: row.updated_at.toISOString(),
  };
}
function isTierFourZeroLpBoundary(rankScore: number): boolean {
  return rankScore >= 0 && rankScore <= 2400 && rankScore % 400 === 0;
}

export async function claimLpReconciliationJobs(
  limit = 5,
  leaseSeconds = 120,
): Promise<LpReconciliationQueueItem[]> {
  const safeLimit = Math.max(1, Math.min(50, Math.floor(limit)));
  const safeLeaseSeconds = Math.max(30, Math.min(900, Math.floor(leaseSeconds)));
  const result = await db.query<LpReconciliationQueueRow>(
    `
    WITH due_jobs AS (
      SELECT
        event_participant_id,
        queue_type
      FROM lp_reconciliation_queue
      WHERE
        queue_type = 'SOLORANKED'
        AND next_attempt_at <= NOW()
        AND (
          locked_until IS NULL
          OR locked_until <= NOW()
        )
      ORDER BY
        next_attempt_at ASC,
        event_participant_id ASC,
        queue_type ASC
      FOR UPDATE SKIP LOCKED
      LIMIT $1
    )
    UPDATE lp_reconciliation_queue AS queue
    SET
      attempt_count = queue.attempt_count + 1,
      last_attempt_at = NOW(),
      locked_until = NOW() + ($2 * INTERVAL '1 second'),
      updated_at = NOW()
    FROM due_jobs
    WHERE
      queue.event_participant_id = due_jobs.event_participant_id
      AND queue.queue_type = due_jobs.queue_type
    RETURNING
      queue.event_participant_id,
      queue.queue_type,
      queue.attempt_count,
      queue.next_attempt_at,
      queue.last_attempt_at,
      queue.last_error,
      queue.locked_until,
      queue.created_at,
      queue.updated_at
      `,
    [safeLimit, safeLeaseSeconds],
  );
  return result.rows.map(mapQueueItem);
}
export async function completeClaimedLpReconciliation(
  eventParticipantId: number,
  attemptCount: number,
  queueType: LeagueRankedQueue = 'SOLORANKED',
): Promise<boolean> {
  const result = await db.query(
    `
      DELETE FROM lp_reconciliation_queue queue
      WHERE
        queue.event_participant_id = $1
        AND queue.attempt_count = $2
        AND queue.queue_type = $3
        AND queue.locked_until IS NOT NULL
        AND queue.locked_until > NOW()
        AND NOT EXISTS (
          SELECT 1
          FROM event_matches match
          WHERE
            match.event_participant_id = queue.event_participant_id
            AND match.queue_type = queue.queue_type
            AND match.lp_delta_status IN (
              'pending',
              'unknown'
            )
        )
    `,
    [eventParticipantId, attemptCount, queueType],
  );
  return result.rowCount === 1;
}
export async function retryClaimedLpReconciliation(
  eventParticipantId: number,
  attemptCount: number,
  delaySeconds: number,
  error: string | null,
  queueType: LeagueRankedQueue = 'SOLORANKED',
): Promise<boolean> {
  const safeDelaySeconds = Math.max(30, Math.min(86_400, Math.floor(delaySeconds)));
  const result = await db.query(
    `
      UPDATE lp_reconciliation_queue queue
      SET
        next_attempt_at = CASE
          WHEN EXISTS (
            SELECT 1
            FROM lp_rank_observations observation
            WHERE
              observation.event_participant_id = queue.event_participant_id
              AND observation.queue_type = queue.queue_type
              AND observation.created_at > queue.last_attempt_at
          )
          THEN NOW()
          ELSE NOW() + ($3 * INTERVAL '1 second')
        END,
        last_error = $4,
        locked_until = NULL,
        updated_at = NOW()
      WHERE
        queue.event_participant_id = $1
        AND queue.attempt_count = $2
        AND queue.queue_type = $5
        AND queue.locked_until IS NOT NULL
        AND queue.locked_until > NOW()
    `,
    [eventParticipantId, attemptCount, safeDelaySeconds, error, queueType],
  );
  return result.rowCount === 1;
}
export async function releaseClaimedLpReconciliation(
  eventParticipantId: number,
  attemptCount: number,
  queueType: LeagueRankedQueue = 'SOLORANKED',
): Promise<boolean> {
  const result = await db.query(
    `
      UPDATE lp_reconciliation_queue
      SET
        locked_until = NULL,
        updated_at = NOW()
      WHERE
        event_participant_id = $1
        AND attempt_count = $2
        AND queue_type = $3
        AND locked_until IS NOT NULL
        AND locked_until > NOW()
    `,
    [eventParticipantId, attemptCount, queueType],
  );
  return result.rowCount === 1;
}
export async function getLpReconciliationContext(
  eventParticipantId: number,
  queueType: LeagueRankedQueue = 'SOLORANKED',
): Promise<LpReconciliationContext | null> {
  const participantResult = await db.query<ReconciliationParticipantRow>(
    `
      SELECT
        ep.id AS event_participant_id,
        ep.event_id,
        e.status AS event_status,
        e.ends_at AS event_ends_at,

        p.id AS player_id,
        p.game_name,
        p.tag_line,
        p.region,

        CASE
          WHEN $2 = 'SOLORANKED'
            THEN ep.start_rank_score
          ELSE ers.start_rank_score
        END AS start_rank_score,

        CASE
          WHEN $2 = 'SOLORANKED'
            THEN ep.end_rank_score
          ELSE ers.end_rank_score
        END AS end_rank_score

      FROM event_participants ep

      JOIN events e
        ON e.id = ep.event_id

      JOIN players p
        ON p.id = ep.player_id

      LEFT JOIN event_participant_rank_snapshots ers
        ON ers.event_participant_id = ep.id
        AND ers.queue_type = $2

      WHERE ep.id = $1
      LIMIT 1
    `,
    [eventParticipantId, queueType],
  );
  const participant = participantResult.rows[0];
  if (!participant) {
    return null;
  }
  if (participant.start_rank_score === null) {
    throw new Error(`LP_QUEUE_START_RANK_UNAVAILABLE: ` + `${eventParticipantId}/${queueType}`);
  }

  const firstUnresolvedResult = await db.query<ReconciliationMatchRow>(
    `
      SELECT
        em.id,
        em.provider_match_id,
        em.game_created_at,
        em.duration_seconds,
        em.result,
        em.lp_delta_status
      FROM event_matches em
      WHERE
        em.event_participant_id = $1
        AND em.queue_type = $2
        AND em.lp_delta_status IN ('pending', 'unknown')
      ORDER BY
        em.game_created_at ASC,
        em.id ASC
      LIMIT 1
    `,
    [eventParticipantId, queueType],
  );
  const firstUnresolved = firstUnresolvedResult.rows[0];
  if (!firstUnresolved) {
    return {
      eventParticipantId: Number(participant.event_participant_id),
      queueType,
      eventId: Number(participant.event_id),
      eventStatus: participant.event_status,
      playerId: Number(participant.player_id),
      gameName: participant.game_name,
      tagLine: participant.tag_line,
      region: participant.region,
      startRankScore: participant.start_rank_score,
      leftRankScore: participant.start_rank_score,
      rightBoundaryAt: null,
      rightRankScore: null,
      unresolvedBlockSynchronized: true,
      rankObservations: [],
      unresolvedMatches: [],
    };
  }
  const leftAnchorResult = await db.query<{
    rank_score_after: number;
  }>(
    `
      SELECT
        rank_score_after

      FROM event_matches

      WHERE
        event_participant_id = $1
        AND queue_type = $4
        AND (
          game_created_at,
          id
        ) < (
          $2,
          $3
        )
        AND lp_delta_status = 'resolved'
        AND rank_score_after IS NOT NULL

      ORDER BY
        game_created_at DESC,
        id DESC

      LIMIT 1
    `,
    [eventParticipantId, firstUnresolved.game_created_at, firstUnresolved.id, queueType],
  );
  const leftRankScore = leftAnchorResult.rows[0]?.rank_score_after ?? participant.start_rank_score;
  const rightBoundaryResult = await db.query<ReconciliationAnchorRow>(
    `
      SELECT
        id,
        game_created_at,
        lp_delta,
        rank_score_after

      FROM event_matches

      WHERE
        event_participant_id = $1
        AND queue_type = $4
        AND (
          game_created_at,
          id
        ) > (
          $2,
          $3
        )
        AND lp_delta_status = 'resolved'

      ORDER BY
        game_created_at ASC,
        id ASC

      LIMIT 1
    `,
    [eventParticipantId, firstUnresolved.game_created_at, firstUnresolved.id, queueType],
  );
  const rightBoundary = rightBoundaryResult.rows[0] ?? null;
  let rightRankScore: number | null = null;
  let rightBoundaryAt: string | null = null;
  if (
    rightBoundary?.rank_score_after !== null &&
    rightBoundary?.rank_score_after !== undefined &&
    rightBoundary.lp_delta !== null
  ) {
    rightRankScore = rightBoundary.rank_score_after - rightBoundary.lp_delta;
    rightBoundaryAt = rightBoundary.game_created_at.toISOString();
  }
  let unresolvedResult;
  if (rightBoundary) {
    unresolvedResult = await db.query<ReconciliationMatchRow>(
      `
        SELECT
          em.id,
          em.provider_match_id,
          em.game_created_at,
          em.duration_seconds,
          em.result,
          em.lp_delta_status

        FROM event_matches em

        WHERE
          event_participant_id = $1
          AND queue_type = $6
          AND lp_delta_status IN (
            'pending',
            'unknown'
          )
          AND (
            game_created_at,
            id
          ) >= (
            $2,
            $3
          )
          AND (
            game_created_at,
            id
          ) < (
            $4,
            $5
          )

        ORDER BY
          game_created_at ASC,
          id ASC
      `,
      [
        eventParticipantId,
        firstUnresolved.game_created_at,
        firstUnresolved.id,
        rightBoundary.game_created_at,
        rightBoundary.id,
        queueType,
      ],
    );
  } else {
    unresolvedResult = await db.query<ReconciliationMatchRow>(
      `
        SELECT
          em.id,
          em.provider_match_id,
          em.game_created_at,
          em.duration_seconds,
          em.result,
          em.lp_delta_status

        FROM event_matches em

        WHERE
          event_participant_id = $1
          AND queue_type = $4
          AND lp_delta_status IN (
            'pending',
            'unknown'
          )
          AND (
            game_created_at,
            id
          ) >= (
            $2,
            $3
          )

        ORDER BY
          game_created_at ASC,
          id ASC
      `,
      [eventParticipantId, firstUnresolved.game_created_at, firstUnresolved.id, queueType],
    );
  }
  const rankObservations = await getLpRankObservations(eventParticipantId, queueType);
  const lastUnresolved = unresolvedResult.rows.at(-1);
  let unresolvedBlockSynchronized = false;
  if (lastUnresolved) {
    const syncResult = await db.query<{ synchronized: boolean }>(
      `
        SELECT EXISTS (
          SELECT 1
          FROM event_matches
          WHERE
            event_participant_id = $1
            AND queue_type = $4
            AND is_sync_anchor = TRUE
            AND (
              game_created_at,
              id
            ) >= (
              $2,
              $3
            )
        ) AS synchronized
      `,
      [eventParticipantId, lastUnresolved.game_created_at, lastUnresolved.id, queueType],
    );
    unresolvedBlockSynchronized = syncResult.rows[0]?.synchronized ?? false;
  }
  return {
    eventParticipantId: Number(participant.event_participant_id),
    queueType,
    eventId: Number(participant.event_id),
    eventStatus: participant.event_status,
    playerId: Number(participant.player_id),
    gameName: participant.game_name,
    tagLine: participant.tag_line,
    region: participant.region,
    startRankScore: participant.start_rank_score,
    leftRankScore,
    rightRankScore,
    rightBoundaryAt,
    unresolvedBlockSynchronized,
    rankObservations,
    unresolvedMatches: unresolvedResult.rows.map((match) => ({
      id: Number(match.id),
      providerMatchId: match.provider_match_id,
      gameCreatedAt: match.game_created_at.toISOString(),
      durationSeconds: match.duration_seconds,
      result: match.result,
      lpDeltaStatus: match.lp_delta_status,
    })),
  };
}
export async function applyLpReconciliationResolutions(
  request: ApplyLpReconciliationRequest,
): Promise<ApplyLpReconciliationResult> {
  const {
    eventParticipantId,
    queueType = 'SOLORANKED',
    attemptCount,
    expectedLeftRankScore,
    expectedRightRankScore,
    expectedRightBoundaryAt,
    resolutions,
  } = request;
  if (resolutions.length === 0) {
    return {
      applied: false,
      resolvedMatches: 0,
      remainingUnresolved: true,
      reason: 'No LP resolutions supplied',
    };
  }
  const client = await db.connect();
  try {
    await client.query('BEGIN');
    const participantResult = await client.query<ReconciliationApplyParticipantRow>(
      `
        SELECT
          CASE
            WHEN $2 = 'SOLORANKED'
              THEN ep.start_rank_score
            ELSE ers.start_rank_score
          END AS start_rank_score,

          CASE
            WHEN $2 = 'SOLORANKED'
              THEN ep.end_rank_score
            ELSE ers.end_rank_score
          END AS end_rank_score,

          e.status AS event_status,
          e.ends_at AS event_ends_at

        FROM event_participants ep

        JOIN events e
          ON e.id = ep.event_id

        LEFT JOIN event_participant_rank_snapshots ers
          ON ers.event_participant_id = ep.id
          AND ers.queue_type = $2

        WHERE ep.id = $1

        FOR UPDATE OF ep
      `,
      [eventParticipantId, queueType],
    );
    const participant = participantResult.rows[0];
    if (!participant) {
      await client.query('COMMIT');
      return {
        applied: false,
        resolvedMatches: 0,
        remainingUnresolved: false,
        reason: `Event participant ${eventParticipantId} ` + `no longer exists`,
      };
    }
    if (participant.start_rank_score === null) {
      await client.query('COMMIT');
      return {
        applied: false,
        resolvedMatches: 0,
        remainingUnresolved: true,
        reason: `Start rank unavailable for ${queueType}`,
      };
    }
    const matchesResult = await client.query<ReconciliationApplyMatchRow>(
      `
          SELECT
            id,
            provider_match_id,
            game_created_at,
            result,
            lp_delta,
            rank_score_after,
            lp_delta_status,
            is_sync_anchor

          FROM event_matches

          WHERE
            event_participant_id = $1
            AND queue_type = $2

          ORDER BY
            game_created_at ASC,
            id ASC

          FOR UPDATE
        `,
      [eventParticipantId, queueType],
    );
    const matches = matchesResult.rows;
    const firstUnresolvedIndex = matches.findIndex(
      (match) => match.lp_delta_status === 'pending' || match.lp_delta_status === 'unknown',
    );
    if (firstUnresolvedIndex === -1) {
      await client.query('COMMIT');
      return {
        applied: false,
        resolvedMatches: 0,
        remainingUnresolved: false,
        reason: null,
      };
    }
    const claimResult = await client.query<ReconciliationApplyClaimRow>(
      `
          SELECT
            attempt_count,
            (
              locked_until IS NOT NULL
              AND locked_until > NOW()
            ) AS lease_active

          FROM lp_reconciliation_queue

          WHERE
            event_participant_id = $1
            AND queue_type = $2

          FOR UPDATE
        `,
      [eventParticipantId, queueType],
    );
    const claim = claimResult.rows[0];
    if (!claim || claim.attempt_count !== attemptCount || !claim.lease_active) {
      await client.query('COMMIT');
      return {
        applied: false,
        resolvedMatches: 0,
        remainingUnresolved: true,
        reason: 'LP reconciliation claim is no longer active',
      };
    }
    let blockEndIndex = firstUnresolvedIndex;
    while (
      blockEndIndex < matches.length &&
      (matches[blockEndIndex].lp_delta_status === 'pending' ||
        matches[blockEndIndex].lp_delta_status === 'unknown')
    ) {
      blockEndIndex++;
    }
    const unresolvedBlock = matches.slice(firstUnresolvedIndex, blockEndIndex);
    const unresolvedBlockSynchronized = matches.some(
      (match, index) => match.is_sync_anchor && index >= blockEndIndex - 1,
    );
    if (!unresolvedBlockSynchronized) {
      await client.query('COMMIT');
      return {
        applied: false,
        resolvedMatches: 0,
        remainingUnresolved: true,
        reason: 'Unresolved block is not fully synchronized',
      };
    }
    if (resolutions.length > unresolvedBlock.length) {
      await client.query('COMMIT');
      return {
        applied: false,
        resolvedMatches: 0,
        remainingUnresolved: true,
        reason:
          `Unresolved block contains only ` +
          `${unresolvedBlock.length} match(es), but ` +
          `${resolutions.length} resolutions were supplied`,
      };
    }
    let actualLeftRankScore = participant.start_rank_score;
    for (let index = firstUnresolvedIndex - 1; index >= 0; index--) {
      const match = matches[index];
      if (match.lp_delta_status === 'resolved' && match.rank_score_after !== null) {
        actualLeftRankScore = match.rank_score_after;
        break;
      }
    }
    if (actualLeftRankScore !== expectedLeftRankScore) {
      await client.query('COMMIT');
      return {
        applied: false,
        resolvedMatches: 0,
        remainingUnresolved: true,
        reason:
          `Left rank anchor changed from ` + `${expectedLeftRankScore} to ${actualLeftRankScore}`,
      };
    }
    const targetMatches = unresolvedBlock.slice(0, resolutions.length);
    for (let index = 0; index < targetMatches.length; index++) {
      if (targetMatches[index].provider_match_id !== resolutions[index].providerMatchId) {
        await client.query('COMMIT');
        return {
          applied: false,
          resolvedMatches: 0,
          remainingUnresolved: true,
          reason: 'LP resolutions no longer match the earliest ' + 'unresolved prefix',
        };
      }
    }
    let calculatedRankScore = actualLeftRankScore;
    for (let index = 0; index < resolutions.length; index++) {
      const resolution = resolutions[index];
      const match = targetMatches[index];
      if (!Number.isInteger(resolution.lpDelta) || !Number.isInteger(resolution.rankScoreAfter)) {
        await client.query('COMMIT');
        return {
          applied: false,
          resolvedMatches: 0,
          remainingUnresolved: true,
          reason: `Invalid LP resolution for match ${resolution.providerMatchId}`,
        };
      }
      if (
        resolution.observationId !== undefined &&
        (!Number.isInteger(resolution.observationId) || resolution.observationId <= 0)
      ) {
        await client.query('COMMIT');
        return {
          applied: false,
          resolvedMatches: 0,
          remainingUnresolved: true,
          reason: `Invalid LP observation evidence for match ${resolution.providerMatchId}`,
        };
      }
      if (resolution.isRemake === true && resolution.observationId === undefined) {
        await client.query('COMMIT');
        return {
          applied: false,
          resolvedMatches: 0,
          remainingUnresolved: true,
          reason:
            `Remake resolution for match ${resolution.providerMatchId} ` +
            `requires observation evidence`,
        };
      }
      const rankScoreBefore = resolution.rankScoreAfter - resolution.lpDelta;
      const protectedZeroLpLossValid =
        resolution.isProtectedZeroLpLoss === true &&
        resolution.isRemake !== true &&
        match.result === 'LOSE' &&
        resolution.lpDelta === 0 &&
        resolution.rankScoreAfter === rankScoreBefore &&
        isTierFourZeroLpBoundary(rankScoreBefore) &&
        resolution.observationId !== undefined;
      const directionValid =
        (resolution.isRemake === true && resolution.lpDelta === 0) ||
        protectedZeroLpLossValid ||
        (resolution.isRemake !== true &&
          resolution.isProtectedZeroLpLoss !== true &&
          match.result === 'WIN' &&
          resolution.lpDelta > 0) ||
        (resolution.isRemake !== true &&
          resolution.isProtectedZeroLpLoss !== true &&
          match.result === 'LOSE' &&
          resolution.lpDelta < 0);
      if (resolution.isProtectedZeroLpLoss === true && resolution.observationId === undefined) {
        await client.query('COMMIT');
        return {
          applied: false,
          resolvedMatches: 0,
          remainingUnresolved: true,
          reason:
            `Protected zero-LP loss resolution for match ` +
            `${resolution.providerMatchId} requires observation evidence`,
        };
      }
      if (!directionValid) {
        await client.query('COMMIT');
        return {
          applied: false,
          resolvedMatches: 0,
          remainingUnresolved: true,
          reason: `LP direction does not match result for match ` + `${resolution.providerMatchId}`,
        };
      }
      calculatedRankScore += resolution.lpDelta;
      if (calculatedRankScore !== resolution.rankScoreAfter) {
        await client.query('COMMIT');
        return {
          applied: false,
          resolvedMatches: 0,
          remainingUnresolved: true,
          reason: `Invalid LP chain for match ` + `${resolution.providerMatchId}`,
        };
      }
    }
    const resolvesEntireBlock = resolutions.length === unresolvedBlock.length;
    const rightBoundary = blockEndIndex < matches.length ? matches[blockEndIndex] : null;
    let actualRightRankScore: number | null = null;
    let actualRightBoundaryAt: string | null = null;
    if (
      rightBoundary?.lp_delta_status === 'resolved' &&
      rightBoundary.rank_score_after !== null &&
      rightBoundary.lp_delta !== null
    ) {
      actualRightRankScore = rightBoundary.rank_score_after - rightBoundary.lp_delta;
      actualRightBoundaryAt = rightBoundary.game_created_at.toISOString();
    }
    if (resolvesEntireBlock && rightBoundary !== null) {
      if (expectedRightRankScore === null || expectedRightBoundaryAt === null) {
        await client.query('COMMIT');
        return {
          applied: false,
          resolvedMatches: 0,
          remainingUnresolved: true,
          reason: 'Complete unresolved block requires a stable right rank anchor',
        };
      }
      if (
        actualRightRankScore !== expectedRightRankScore ||
        actualRightBoundaryAt !== expectedRightBoundaryAt
      ) {
        await client.query('COMMIT');
        return {
          applied: false,
          resolvedMatches: 0,
          remainingUnresolved: true,
          reason: 'Right rank anchor changed during reconciliation',
        };
      }
      if (calculatedRankScore !== actualRightRankScore) {
        await client.query('COMMIT');
        return {
          applied: false,
          resolvedMatches: 0,
          remainingUnresolved: true,
          reason:
            `Resolved LP chain ended at ` +
            `${calculatedRankScore}, expected ` +
            `${actualRightRankScore}`,
        };
      }
    }
    for (let index = 0; index < resolutions.length; index++) {
      const resolution = resolutions[index];

      if (resolution.observationId !== undefined) {
        continue;
      }
      const usesRightBoundary =
        resolvesEntireBlock && rightBoundary !== null && index === resolutions.length - 1;
      if (!usesRightBoundary) {
        await client.query('COMMIT');
        return {
          applied: false,
          resolvedMatches: 0,
          remainingUnresolved: true,
          reason: `LP resolution for match ${resolution.providerMatchId} has no evidence`,
        };
      }
    }
    for (let index = 0; index < targetMatches.length; index++) {
      const match = targetMatches[index];
      const resolution = resolutions[index];
      const observationId = resolution.observationId ?? null;
      const rankScoreBefore = resolution.rankScoreAfter - resolution.lpDelta;
      const updateResult = await client.query(
        `
            UPDATE event_matches
            SET
              lp_delta = $2,
              rank_score_before = $3,
              rank_score_after = $4,
              lp_resolution_method = CASE
                WHEN $5::BIGINT IS NULL THEN 'right_boundary'
                ELSE 'observation'
              END,
              lp_resolution_observation_id = $5,
              is_remake = $6,
              lp_resolved_at = NOW(),
              lp_delta_status = 'resolved',
              updated_at = NOW()
            WHERE
              id = $1
              AND event_participant_id = $7
              AND queue_type = $8
              AND lp_delta_status IN (
                'pending',
                'unknown'
              )
              AND (
                $5::BIGINT IS NULL
                OR EXISTS (
                  SELECT 1
                  FROM lp_rank_observations observation
                  WHERE
                    observation.id = $5
                    AND observation.event_participant_id = $7
                    AND observation.queue_type = $8
                    AND observation.rank_score = $4
                )
              )

          `,
        [
          match.id,
          resolution.lpDelta,
          rankScoreBefore,
          resolution.rankScoreAfter,
          observationId,
          resolution.isRemake === true,
          eventParticipantId,
          queueType,
        ],
      );
      if (updateResult.rowCount !== 1) {
        throw new Error(`Could not apply LP reconciliation for match ` + `${match.id}`);
      }
    }
    if (rightBoundary === null) {
      const snapshotUpdateResult = await client.query(
        `
      UPDATE event_participant_rank_snapshots
      SET last_resolved_rank_score = $3
      WHERE
        event_participant_id = $1
        AND queue_type = $2
    `,
        [eventParticipantId, queueType, calculatedRankScore],
      );
      if (snapshotUpdateResult.rowCount !== 1) {
        throw new Error(
          `Could not update rank snapshot for ` + `${eventParticipantId}/${queueType}`,
        );
      }
      if (queueType === 'SOLORANKED') {
        await client.query(
          `
            UPDATE event_participants
            SET
              last_resolved_rank_score = $2,
              updated_at = NOW()
            WHERE id = $1
          `,
          [eventParticipantId, calculatedRankScore],
        );
      }
    }
    const remainingResult = await client.query<{
      has_unresolved: boolean;
    }>(
      `
        SELECT EXISTS (
          SELECT 1

          FROM event_matches

          WHERE
            event_participant_id = $1
            AND queue_type = $2
            AND lp_delta_status IN (
              'pending',
              'unknown'
            )
        ) AS has_unresolved
      `,
      [eventParticipantId, queueType],
    );
    const remainingUnresolved = remainingResult.rows[0]?.has_unresolved ?? false;
    await client.query('COMMIT');
    return {
      applied: true,
      resolvedMatches: resolutions.length,
      remainingUnresolved,
      reason: null,
    };
  } catch (error) {
    await client.query('ROLLBACK');
    throw error;
  } finally {
    client.release();
  }
}
export async function recordLpRankObservation(
  eventParticipantId: number,
  rankScore: number,
  observedAt = new Date(),
  force = false,
  queueType: LeagueRankedQueue = 'SOLORANKED',
): Promise<boolean> {
  const result = await db.query<{ inserted: boolean }>(
    `
      WITH latest AS (
        SELECT rank_score
        FROM lp_rank_observations
        WHERE
          event_participant_id = $1
          AND queue_type = $5
        ORDER BY observed_at DESC, id DESC
        LIMIT 1
      ),
      inserted AS (
        INSERT INTO lp_rank_observations (
          event_participant_id,
          queue_type,
          rank_score,
          observed_at
        )
        SELECT $1, $5, $2, $3
        WHERE
          $4
          OR NOT EXISTS (
            SELECT 1
            FROM latest
            WHERE rank_score = $2
          )
        RETURNING id
      ),
      woken AS (
        UPDATE lp_reconciliation_queue
        SET
          next_attempt_at = NOW(),
          updated_at = NOW()
        WHERE
          event_participant_id = $1
          AND queue_type = $5
          AND EXISTS (SELECT 1 FROM inserted)
        RETURNING event_participant_id
      )
      SELECT EXISTS (
        SELECT 1 FROM inserted
      ) AS inserted
    `,
    [eventParticipantId, rankScore, observedAt, force, queueType],
  );
  return result.rows[0]?.inserted ?? false;
}
export async function recordLpProviderHistoryObservations(
  eventParticipantId: number,
  observations: LpProviderHistoryObservation[],
): Promise<number> {
  if (observations.length === 0) {
    return 0;
  }
  const rankScores = observations.map((observation) => {
    if (!Number.isInteger(observation.rankScore) || observation.rankScore < 0) {
      throw new Error(`Invalid provider history rank score: ${observation.rankScore}`);
    }
    return observation.rankScore;
  });
  const observedAts = observations.map((observation) => {
    if (!Number.isFinite(observation.observedAt.getTime())) {
      throw new Error('Invalid provider history observation timestamp');
    }

    return observation.observedAt.toISOString();
  });
  const result = await db.query<{ inserted_count: number }>(
    `
      WITH inserted AS (
      INSERT INTO lp_rank_observations (
        event_participant_id,
        queue_type,
        rank_score,
        observed_at,
        source
      )
      SELECT
        $1,
        'SOLORANKED',
        history.rank_score,
        history.observed_at,
        'provider_history'
      FROM UNNEST(
        $2::integer[],
        $3::timestamptz[]
      ) AS history (
        rank_score,
        observed_at
      )
      ON CONFLICT (
        event_participant_id,
        queue_type,
        observed_at,
        rank_score,
        source
      )
      DO NOTHING
      RETURNING id
      ),
      woken AS (
        UPDATE lp_reconciliation_queue
        SET
          next_attempt_at = NOW(),
          updated_at = NOW()
        WHERE
          event_participant_id = $1
          AND queue_type = 'SOLORANKED'
          AND EXISTS (
            SELECT 1
            FROM inserted
          )
        RETURNING event_participant_id
      )
      SELECT COUNT(*)::integer AS inserted_count
      FROM inserted
    `,
    [eventParticipantId, rankScores, observedAts],
  );
  return result.rows[0]?.inserted_count ?? 0;
}
async function getLpRankObservations(
  eventParticipantId: number,
  queueType: LeagueRankedQueue,
): Promise<LpRankObservation[]> {
  const result = await db.query<LpRankObservationRow>(
    `
      SELECT
        id,
        event_participant_id,
        rank_score,
        observed_at,
        source
      FROM lp_rank_observations
      WHERE
        event_participant_id = $1
        AND queue_type = $2
      ORDER BY observed_at ASC, id ASC
    `,
    [eventParticipantId, queueType],
  );
  return result.rows.map((row) => ({
    id: Number(row.id),
    eventParticipantId: Number(row.event_participant_id),
    rankScore: row.rank_score,
    observedAt: row.observed_at.toISOString(),
    source: row.source,
  }));
}
