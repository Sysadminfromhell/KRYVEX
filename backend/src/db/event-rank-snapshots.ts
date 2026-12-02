import { db } from './client';
import type { LeagueRankedQueue } from '../domain/league-queues';

export interface QueueRankSnapshot {
  eventParticipantId: number;
  queueType: LeagueRankedQueue;
  startRankScore: number | null;
  endRankScore: number | null;
  lastResolvedRankScore: number | null;
  startCapturedAt: string;
  endCapturedAt: string | null;
}
export interface CaptureQueueStartInput {
  eventParticipantId: number;
  queueType: LeagueRankedQueue;
  tier: string | null;
  division: number | null;
  lp: number | null;
  rankScore: number | null;
  capturedAt: Date;
}
interface QueueRankSnapshotRow {
  event_participant_id: string;
  queue_type: LeagueRankedQueue;
  start_rank_score: number | null;
  end_rank_score: number | null;
  last_resolved_rank_score: number | null;
  start_captured_at: Date;
  end_captured_at: Date | null;
}
export interface CaptureQueueEndInput {
  eventParticipantId: number;
  queueType: LeagueRankedQueue;
  tier: string | null;
  division: number | null;
  lp: number | null;
  rankScore: number | null;
  capturedAt: Date;
}

export async function captureQueueStartSnapshot(input: CaptureQueueStartInput): Promise<boolean> {
  const result = await db.query(
    `
      INSERT INTO event_participant_rank_snapshots (
        event_participant_id,
        queue_type,
        start_tier,
        start_division,
        start_lp,
        start_rank_score,
        last_resolved_rank_score,
        start_captured_at
      )
      VALUES ($1, $2, $3, $4, $5, $6, $6, $7)
      ON CONFLICT (event_participant_id, queue_type)
      DO NOTHING
    `,
    [
      input.eventParticipantId,
      input.queueType,
      input.tier,
      input.division,
      input.lp,
      input.rankScore,
      input.capturedAt,
    ],
  );
  return result.rowCount === 1;
}
export async function captureQueueEndSnapshot(input: CaptureQueueEndInput): Promise<boolean> {
  const result = await db.query(
    `
      UPDATE event_participant_rank_snapshots
      SET
        end_tier = $3,
        end_division = $4,
        end_lp = $5,
        end_rank_score = $6,
        end_captured_at = $7
      WHERE
        event_participant_id = $1
        AND queue_type = $2
        AND end_captured_at IS NULL
    `,
    [
      input.eventParticipantId,
      input.queueType,
      input.tier,
      input.division,
      input.lp,
      input.rankScore,
      input.capturedAt,
    ],
  );
  return result.rowCount === 1;
}
export async function getQueueRankSnapshot(
  eventParticipantId: number,
  queueType: LeagueRankedQueue,
): Promise<QueueRankSnapshot | null> {
  const result = await db.query<QueueRankSnapshotRow>(
    `
      SELECT
        event_participant_id,
        queue_type,
        start_rank_score,
        end_rank_score,
        last_resolved_rank_score,
        start_captured_at,
        end_captured_at
      FROM event_participant_rank_snapshots
      WHERE
        event_participant_id = $1
        AND queue_type = $2
      LIMIT 1
    `,
    [eventParticipantId, queueType],
  );
  const row = result.rows[0];
  if (!row) {
    return null;
  }
  return {
    eventParticipantId: Number(row.event_participant_id),
    queueType: row.queue_type,
    startRankScore: row.start_rank_score,
    endRankScore: row.end_rank_score,
    lastResolvedRankScore: row.last_resolved_rank_score,
    startCapturedAt: row.start_captured_at.toISOString(),
    endCapturedAt: row.end_captured_at?.toISOString() ?? null,
  };
}
