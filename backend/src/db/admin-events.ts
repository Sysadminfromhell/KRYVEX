import type { PoolClient } from 'pg';
import { db } from './client';
import type { EventConfig, GameId, EventType } from '../domain/event-config';
type AdminEventStatus = 'draft' | 'scheduled' | 'active' | 'ended';
export interface AdminEvent {
  id: number;
  name: string;
  startsAt: string;
  endsAt: string | null;
  status: AdminEventStatus;
  participantCount: number;
  createdAt: string;
  updatedAt: string;
}
interface AdminEventRow {
  id: string;
  name: string;
  starts_at: Date;
  ends_at: Date | null;
  status: AdminEventStatus;
  participant_count: string;
  created_at: Date;
  updated_at: Date;
  game: GameId;
  event_type: EventType;
  source: string;
  game_mode: string;
}
export interface ScheduleAdminEventInput extends EventConfig {
  name: string;
  startsAt: string;
  endsAt: string;
  playerIds?: number[];
}
export interface AdminEvent extends EventConfig {
  id: number;
  name: string;
  startsAt: string;
  endsAt: string | null;
  status: AdminEventStatus;
  participantCount: number;
  createdAt: string;
  updatedAt: string;
}
function isEventScheduleConflict(error: unknown): boolean {
  return (
    typeof error === 'object' &&
    error !== null &&
    'code' in error &&
    error.code === '23P01' &&
    'constraint' in error &&
    error.constraint === 'events_open_time_no_overlap'
  );
}
export async function scheduleAdminEvent(input: ScheduleAdminEventInput): Promise<AdminEvent> {
  const name = input.name.trim();
  const startsAt = new Date(input.startsAt);
  const endsAt = new Date(input.endsAt);
  if (!name) {
    throw new Error('EVENT_NAME_REQUIRED');
  }
  if (Number.isNaN(startsAt.getTime()) || Number.isNaN(endsAt.getTime())) {
    throw new Error('INVALID_EVENT_DATE');
  }
  if (endsAt <= startsAt) {
    throw new Error('EVENT_END_BEFORE_START');
  }
  if (startsAt.getTime() < Date.now()) {
    throw new Error('EVENT_START_IN_PAST');
  }
  const client = await db.connect();
  try {
    await client.query('BEGIN');
    const result = await client.query<{ id: string }>(
      `
    INSERT INTO events (
      name,
      starts_at,
      ends_at,
      status,
      game,
      event_type,
      source,
      game_mode
    )
    VALUES (
      $1,
      $2,
      $3,
      'scheduled',
      $4,
      $5,
      $6,
      $7
    )
    RETURNING id
    `,
      [name, startsAt, endsAt, input.game, input.eventType, input.source, input.gameMode],
    );
    const eventId = Number(result.rows[0].id);
    let selectedPlayerIds = input.playerIds;
    if (selectedPlayerIds === undefined) {
      const enabledPlayersResult = await client.query<{
        id: string;
      }>(
        `
        SELECT id
        FROM players
        WHERE enabled = TRUE
        ORDER BY id
        `,
      );
      selectedPlayerIds = enabledPlayersResult.rows.map((row) => Number(row.id));
    }
    await replaceEventPlayerSelections(client, eventId, selectedPlayerIds);
    await client.query('COMMIT');
    const event = await getAdminEventById(eventId);
    if (!event || event.id !== eventId) {
      throw new Error('EVENT_NOT_FOUND_AFTER_SCHEDULE');
    }
    return event;
  } catch (error) {
    await client.query('ROLLBACK');
    if (isEventScheduleConflict(error)) {
      throw new Error('EVENT_SCHEDULE_CONFLICT');
    }
    throw error;
  } finally {
    client.release();
  }
}
export async function updateScheduledEvent(
  eventId: number,
  input: ScheduleAdminEventInput,
): Promise<AdminEvent> {
  const name = input.name.trim();
  const startsAt = new Date(input.startsAt);
  const endsAt = new Date(input.endsAt);
  if (!name) {
    throw new Error('EVENT_NAME_REQUIRED');
  }
  if (Number.isNaN(startsAt.getTime()) || Number.isNaN(endsAt.getTime())) {
    throw new Error('INVALID_EVENT_DATE');
  }
  if (endsAt <= startsAt) {
    throw new Error('EVENT_END_BEFORE_START');
  }
  if (startsAt.getTime() < Date.now()) {
    throw new Error('EVENT_START_IN_PAST');
  }
  const client = await db.connect();
  try {
    await client.query('BEGIN');

    const result = await client.query<{ id: string }>(
      `
      UPDATE events
      SET
        name = $2,
        starts_at = $3,
        ends_at = $4,
        game = $5,
        event_type = $6,
        source = $7,
        game_mode = $8,
        updated_at = NOW()
      WHERE
        id = $1
        AND status = 'scheduled'
      RETURNING id
      `,
      [eventId, name, startsAt, endsAt, input.game, input.eventType, input.source, input.gameMode],
    );

    if (result.rows.length === 0) {
      throw new Error('SCHEDULED_EVENT_NOT_FOUND');
    }
    if (input.playerIds !== undefined) {
      await replaceEventPlayerSelections(client, eventId, input.playerIds);
    }
    await client.query('COMMIT');
    const event = await getAdminEventById(eventId);
    if (!event || event.id !== eventId) {
      throw new Error('EVENT_NOT_FOUND_AFTER_UPDATE');
    }
    return event;
  } catch (error) {
    await client.query('ROLLBACK');
    if (isEventScheduleConflict(error)) {
      throw new Error('EVENT_SCHEDULE_CONFLICT');
    }
    throw error;
  } finally {
    client.release();
  }
}
export async function cancelScheduledEvent(eventId: number): Promise<void> {
  const result = await db.query<{
    id: string;
  }>(
    `
    DELETE FROM events
    WHERE
      id = $1
      AND status = 'scheduled'
    RETURNING id
    `,
    [eventId],
  );
  if (result.rows.length === 0) {
    throw new Error('SCHEDULED_EVENT_NOT_FOUND');
  }
}
function mapAdminEvent(row: AdminEventRow): AdminEvent {
  return {
    id: Number(row.id),
    name: row.name,
    startsAt: row.starts_at.toISOString(),
    endsAt: row.ends_at?.toISOString() ?? null,
    status: row.status,
    participantCount: Number(row.participant_count),
    createdAt: row.created_at.toISOString(),
    updatedAt: row.updated_at.toISOString(),
    game: row.game,
    eventType: row.event_type,
    source: row.source,
    gameMode: row.game_mode,
  };
}
export async function getAdminEvents(): Promise<AdminEvent[]> {
  const result = await db.query<AdminEventRow>(
    `
    SELECT
      e.id,
      e.name,
      e.game,
      e.event_type,
      e.source,
      e.game_mode,
      e.starts_at,
      e.ends_at,
      e.status,
      e.created_at,
      e.updated_at,
      CASE
        WHEN e.status = 'scheduled' THEN (
          SELECT COUNT(*)::TEXT
          FROM event_player_selections eps
          WHERE eps.event_id = e.id
        )
        ELSE (
          SELECT COUNT(*)::TEXT
          FROM event_participants ep
          WHERE ep.event_id = e.id
        )
      END AS participant_count
    FROM events e
    ORDER BY
      CASE
        WHEN e.status = 'active' THEN 0
        WHEN e.status = 'scheduled' THEN 1
        WHEN e.status = 'draft' THEN 2
        ELSE 3
      END,
      e.starts_at ASC,
      e.id ASC
    `,
  );

  return result.rows.map(mapAdminEvent);
}
export async function getAdminEventById(eventId: number): Promise<AdminEvent | null> {
  const result = await db.query<AdminEventRow>(
    `
    SELECT
      e.id,
      e.name,
      e.game,
      e.event_type,
      e.source,
      e.game_mode,
      e.starts_at,
      e.ends_at,
      e.status,
      e.created_at,
      e.updated_at,
      CASE
        WHEN e.status = 'scheduled' THEN (
          SELECT COUNT(*)::TEXT
          FROM event_player_selections eps
          WHERE eps.event_id = e.id
        )
        ELSE (
          SELECT COUNT(*)::TEXT
          FROM event_participants ep
          WHERE ep.event_id = e.id
        )
      END AS participant_count
    FROM events e
    WHERE e.id = $1
    LIMIT 1
    `,
    [eventId],
  );

  if (result.rows.length === 0) {
    return null;
  }

  return mapAdminEvent(result.rows[0]);
}
export async function updateAdminEventName(
  eventId: number,
  name: string,
): Promise<AdminEvent | null> {
  const trimmedName = name.trim();
  if (!trimmedName) {
    throw new Error('EVENT_NAME_REQUIRED');
  }
  const result = await db.query(
    `
    UPDATE events
    SET
      name = $2,
      updated_at = NOW()
    WHERE id = $1
    RETURNING id
    `,
    [eventId, trimmedName],
  );
  if (result.rows.length === 0) {
    return null;
  }
  return getAdminEventById(eventId);
}
export async function endAdminEvent(
  eventId: number,
  scheduledEndsAt: string | null = null,
): Promise<AdminEvent> {
  const client = await db.connect();
  try {
    await client.query('BEGIN');
    const eventResult = await client.query<{
      id: string;
    }>(
      `
        SELECT id
        FROM events
        WHERE
          id = $1
          AND status = 'active'
        LIMIT 1
        FOR UPDATE
      `,
      [eventId],
    );
    if (eventResult.rows.length === 0) {
      throw new Error('ACTIVE_EVENT_NOT_FOUND');
    }
    const participantCountResult = await client.query<{
      participant_count: string;
    }>(
      `
        SELECT COUNT(*)::TEXT AS participant_count
        FROM event_participants
        WHERE event_id = $1
      `,
      [eventId],
    );
    const participantCount = Number(participantCountResult.rows[0].participant_count);
    const snapshotResult = await client.query(
      `
        WITH legacy_states AS (
          SELECT
            ep.id AS participant_id,
            prq.tier,
            prq.division,
            prq.lp,
            prq.rank_score,
            prq.season_wins,
            prq.season_losses
          FROM event_participants ep
          LEFT JOIN player_ranked_queues prq
            ON prq.player_id = ep.player_id
            AND prq.queue_type = 'SOLORANKED'
          WHERE ep.event_id = $1
        )
        UPDATE event_participants ep
        SET
          end_tier = ls.tier,
          end_division = ls.division,
          end_lp = ls.lp,
          end_rank_score = ls.rank_score,
          end_wins = ls.season_wins,
          end_losses = ls.season_losses,
          ended_snapshot_at = NOW(),
          updated_at = NOW()
        FROM legacy_states ls
        WHERE
          ep.id = ls.participant_id
          AND ep.ended_snapshot_at IS NULL
      `,
      [eventId],
    );
    if (snapshotResult.rowCount !== participantCount) {
      throw new Error('EVENT_END_SNAPSHOT_INCOMPLETE');
    }
    const queueSnapshotCountResult = await client.query<{
      snapshot_count: string;
    }>(
      `
        SELECT COUNT(*)::TEXT AS snapshot_count
        FROM event_participant_rank_snapshots ers
        JOIN event_participants ep
          ON ep.id = ers.event_participant_id
        WHERE ep.event_id = $1
      `,
      [eventId],
    );
    const queueSnapshotCount = Number(queueSnapshotCountResult.rows[0]?.snapshot_count ?? 0);
    if (queueSnapshotCount < participantCount) {
      throw new Error('EVENT_QUEUE_START_SNAPSHOT_INCOMPLETE');
    }
    const missingQueueSnapshotsResult = await client.query<{
      missing_count: string;
    }>(
      `
        SELECT COUNT(*)::TEXT AS missing_count
        FROM event_participants ep
        JOIN events e
          ON e.id = ep.event_id
        WHERE ep.event_id = $1
          AND (
            (
              e.game_mode IN ('ranked_solo', 'ranked_combined')
              AND NOT EXISTS (
                SELECT 1
                FROM event_participant_rank_snapshots ers
                WHERE ers.event_participant_id = ep.id
                  AND ers.queue_type = 'SOLORANKED'
              )
            )
            OR
            (
              e.game_mode IN ('ranked_flex', 'ranked_combined')
              AND NOT EXISTS (
                SELECT 1
                FROM event_participant_rank_snapshots ers
                WHERE ers.event_participant_id = ep.id
                  AND ers.queue_type = 'FLEXRANKED'
              )
            )
          )
       `,
      [eventId],
    );
    const missingQueueSnapshots = Number(missingQueueSnapshotsResult.rows[0]?.missing_count ?? 0);
    if (missingQueueSnapshots > 0) {
      throw new Error('EVENT_REQUIRED_QUEUE_SNAPSHOT_MISSING');
    }
    const missingEndRanksResult = await client.query<{
      missing_count: string;
    }>(
      `
        SELECT COUNT(*)::TEXT AS missing_count
        FROM event_participant_rank_snapshots ers
        JOIN event_participants ep
          ON ep.id = ers.event_participant_id
        LEFT JOIN player_ranked_queues prq
          ON prq.player_id = ep.player_id
          AND prq.queue_type = ers.queue_type
        WHERE
          ep.event_id = $1
          AND ers.start_rank_score IS NOT NULL
          AND (
            prq.player_id IS NULL
            OR prq.tier IS NULL
            OR prq.lp IS NULL
            OR prq.rank_score IS NULL
            OR prq.season_wins IS NULL
            OR prq.season_losses IS NULL
          )
      `,
      [eventId],
    );
    const missingEndRanks = Number(missingEndRanksResult.rows[0]?.missing_count ?? 0);
    if (missingEndRanks > 0) {
      throw new Error('EVENT_REQUIRED_QUEUE_END_RANK_MISSING');
    }
    const queueEndResult = await client.query(
      `
        WITH queue_states AS (
          SELECT
            ers.event_participant_id,
            ers.queue_type,
            prq.tier,
            prq.division,
            prq.lp,
            prq.rank_score
          FROM event_participant_rank_snapshots ers
          JOIN event_participants ep
            ON ep.id = ers.event_participant_id
          LEFT JOIN player_ranked_queues prq
            ON prq.player_id = ep.player_id
            AND prq.queue_type = ers.queue_type
          WHERE ep.event_id = $1
        )
        UPDATE event_participant_rank_snapshots ers
        SET
          end_tier = qs.tier,
          end_division = qs.division,
          end_lp = qs.lp,
          end_rank_score = qs.rank_score,
          end_captured_at = NOW()
        FROM queue_states qs
        WHERE
          ers.event_participant_id = qs.event_participant_id
          AND ers.queue_type = qs.queue_type
          AND ers.end_captured_at IS NULL
      `,
      [eventId],
    );
    if (queueEndResult.rowCount !== queueSnapshotCount) {
      throw new Error('EVENT_QUEUE_END_SNAPSHOT_INCOMPLETE');
    }
    await client.query(
      `
        UPDATE events
        SET
        ends_at = COALESCE($2::TIMESTAMPTZ, NOW()),
        status = 'ended',
        updated_at = NOW()
        WHERE id = $1
      `,
      [eventId, scheduledEndsAt],
    );
    await client.query('COMMIT');
    const event = await getAdminEventById(eventId);
    if (!event || event.id !== eventId) {
      throw new Error('EVENT_NOT_FOUND_AFTER_END');
    }
    return event;
  } catch (error) {
    await client.query('ROLLBACK');
    throw error;
  } finally {
    client.release();
  }
}
export async function getDueScheduledEvent(): Promise<AdminEvent | null> {
  const result = await db.query<AdminEventRow>(
    `
    SELECT
      e.id,
      e.name,
      e.game,
      e.event_type,
      e.source,
      e.game_mode,
      e.starts_at,
      e.ends_at,
      e.status,
      e.created_at,
      e.updated_at,
      (
        SELECT COUNT(*)::TEXT
        FROM event_player_selections eps
        WHERE eps.event_id = e.id
      ) AS participant_count
    FROM events e
    WHERE
      e.status = 'scheduled'
      AND e.starts_at <= NOW()
      AND e.ends_at > NOW()
    ORDER BY e.starts_at ASC
    LIMIT 1
    `,
  );
  if (result.rows.length === 0) {
    return null;
  }
  return mapAdminEvent(result.rows[0]);
}
export async function getEventParticipantPlayerIds(eventId: number): Promise<number[]> {
  const result = await db.query<{
    player_id: string;
  }>(
    `
    SELECT player_id
    FROM event_participants
    WHERE event_id = $1
    ORDER BY player_id
    `,
    [eventId],
  );
  return result.rows.map((row) => Number(row.player_id));
}
function normalizeSelectedPlayerIds(playerIds: number[]): number[] {
  const uniquePlayerIds = [...new Set(playerIds)];
  if (uniquePlayerIds.length === 0) {
    throw new Error('NO_EVENT_PARTICIPANTS_SELECTED');
  }
  if (uniquePlayerIds.some((playerId) => !Number.isSafeInteger(playerId) || playerId <= 0)) {
    throw new Error('INVALID_EVENT_PARTICIPANT_ID');
  }
  return uniquePlayerIds.sort((a, b) => a - b);
}
async function replaceEventPlayerSelections(
  client: PoolClient,
  eventId: number,
  playerIds: number[],
): Promise<number[]> {
  const selectedPlayerIds = normalizeSelectedPlayerIds(playerIds);
  const playersResult = await client.query<{
    id: string;
  }>(
    `
    SELECT id
    FROM players
    WHERE
      id = ANY($1::BIGINT[])
      AND enabled = TRUE
    ORDER BY id
    `,
    [selectedPlayerIds],
  );
  if (playersResult.rows.length !== selectedPlayerIds.length) {
    throw new Error('EVENT_PARTICIPANT_NOT_AVAILABLE');
  }
  await client.query(
    `
    DELETE FROM event_player_selections
    WHERE event_id = $1
    `,
    [eventId],
  );
  await client.query(
    `
    INSERT INTO event_player_selections (
      event_id,
      player_id
    )
    SELECT
      $1,
      UNNEST($2::BIGINT[])
    `,
    [eventId, selectedPlayerIds],
  );
  return selectedPlayerIds;
}

export async function getEventSelectedPlayerIds(eventId: number): Promise<number[]> {
  const result = await db.query<{
    player_id: string;
  }>(
    `
    SELECT player_id
    FROM event_player_selections
    WHERE event_id = $1
    ORDER BY player_id
    `,
    [eventId],
  );
  return result.rows.map((row) => Number(row.player_id));
}
export async function activateScheduledEvent(eventId: number): Promise<AdminEvent> {
  const client = await db.connect();
  try {
    await client.query('BEGIN');
    const eventResult = await client.query(
      `
      SELECT id
      FROM events
      WHERE
        id = $1
        AND status = 'scheduled'
        AND starts_at <= NOW()
        AND ends_at > NOW()
      LIMIT 1
      FOR UPDATE
      `,
      [eventId],
    );
    if (eventResult.rows.length === 0) {
      throw new Error('SCHEDULED_EVENT_NOT_READY');
    }
    const activeEventResult = await client.query(
      `
      SELECT id
      FROM events
      WHERE status = 'active'
      LIMIT 1
      FOR UPDATE
      `,
    );
    if (activeEventResult.rows.length > 0) {
      throw new Error('ACTIVE_EVENT_ALREADY_EXISTS');
    }
    const selectedPlayersResult = await client.query<{
      player_count: string;
    }>(
      `
      SELECT COUNT(*)::TEXT AS player_count
      FROM event_player_selections
      WHERE event_id = $1
      `,
      [eventId],
    );
    const selectedPlayerCount = Number(selectedPlayersResult.rows[0].player_count);
    if (selectedPlayerCount === 0) {
      throw new Error('NO_EVENT_PARTICIPANTS_SELECTED');
    }
    const availablePlayersResult = await client.query<{
      player_count: string;
    }>(
      `
      SELECT COUNT(*)::TEXT AS player_count
      FROM event_player_selections eps
      JOIN players p
        ON p.id = eps.player_id
      WHERE
        eps.event_id = $1
        AND p.enabled = TRUE
      `,
      [eventId],
    );
    const availablePlayerCount = Number(availablePlayersResult.rows[0].player_count);
    if (availablePlayerCount !== selectedPlayerCount) {
      throw new Error('EVENT_PARTICIPANT_NOT_AVAILABLE');
    }
    const snapshotPlayersResult = await client.query<{
      player_count: string;
    }>(
      `
        SELECT COUNT(*)::TEXT AS player_count
        FROM event_player_selections eps
        JOIN players p
          ON p.id = eps.player_id
        JOIN events e
          ON e.id = eps.event_id
        WHERE
          eps.event_id = $1
          AND p.enabled = TRUE
          AND e.game = 'lol'
          AND e.game_mode IN (
            'ranked_solo',
            'ranked_flex',
            'ranked_combined'
          )
          AND EXISTS (
            SELECT 1
            FROM player_ranked_queues prq
            WHERE
              prq.player_id = p.id
              AND prq.tier IS NOT NULL
              AND prq.lp IS NOT NULL
              AND prq.rank_score IS NOT NULL
              AND prq.season_wins IS NOT NULL
              AND prq.season_losses IS NOT NULL
              AND (
                (e.game_mode = 'ranked_solo'
                  AND prq.queue_type = 'SOLORANKED')
                OR
                (e.game_mode = 'ranked_flex'
                  AND prq.queue_type = 'FLEXRANKED')
                OR
                (e.game_mode = 'ranked_combined'
                  AND prq.queue_type IN ('SOLORANKED', 'FLEXRANKED'))
              )
          )
      `,
      [eventId],
    );
    const snapshotPlayerCount = Number(snapshotPlayersResult.rows[0].player_count);
    if (snapshotPlayerCount !== selectedPlayerCount) {
      throw new Error('EVENT_REQUIRED_RANKED_QUEUE_INCOMPLETE');
    }
    const participantResult = await client.query(
      `
        INSERT INTO event_participants (
          event_id,
          player_id,
          start_tier,
          start_division,
          start_lp,
          start_rank_score,
          start_wins,
          start_losses,
          last_resolved_rank_score,
          snapshot_captured_at
        )
        SELECT
          $1,
          p.id,
          solo.tier,
          solo.division,
          solo.lp,
          solo.rank_score,
          solo.season_wins,
          solo.season_losses,
          solo.rank_score,
          NOW()
        FROM event_player_selections eps
        JOIN players p
          ON p.id = eps.player_id
        LEFT JOIN player_ranked_queues solo
          ON solo.player_id = p.id
          AND solo.queue_type = 'SOLORANKED'
          AND solo.rank_score IS NOT NULL
        WHERE
          eps.event_id = $1
          AND p.enabled = TRUE
      `,
      [eventId],
    );
    if (participantResult.rowCount !== selectedPlayerCount) {
      throw new Error('EVENT_PARTICIPANT_SNAPSHOT_FAILED');
    }

    const queueSnapshotResult = await client.query(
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
        SELECT
          ep.id,
          queues.queue_type,
          prq.tier,
          prq.division,
          prq.lp,
          prq.rank_score,
          prq.rank_score,
          ep.snapshot_captured_at
        FROM event_participants ep
        CROSS JOIN (
          VALUES
            ('SOLORANKED'),
            ('FLEXRANKED')
          ) AS queues(queue_type)
        LEFT JOIN player_ranked_queues prq
          ON prq.player_id = ep.player_id
          AND prq.queue_type = queues.queue_type
          AND prq.tier IS NOT NULL
          AND prq.lp IS NOT NULL
          AND prq.rank_score IS NOT NULL
          AND prq.season_wins IS NOT NULL
          AND prq.season_losses IS NOT NULL
        WHERE ep.event_id = $1
        ON CONFLICT (event_participant_id, queue_type)
        DO NOTHING
      `,
      [eventId],
    );
    if (queueSnapshotResult.rowCount !== selectedPlayerCount * 2) {
      throw new Error('EVENT_QUEUE_SNAPSHOT_INCOMPLETE');
    }

    await client.query(
      `
      UPDATE events
      SET
        status = 'active',
        updated_at = NOW()
      WHERE id = $1
      `,
      [eventId],
    );
    await client.query('COMMIT');
    const event = await getAdminEventById(eventId);
    if (!event || event.id !== eventId) {
      throw new Error('EVENT_NOT_FOUND_AFTER_ACTIVATION');
    }
    return event;
  } catch (error) {
    await client.query('ROLLBACK');
    throw error;
  } finally {
    client.release();
  }
}
