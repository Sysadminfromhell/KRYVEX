import { db } from './client';
import type { LeagueRankedQueue } from '../domain/league-queues';

export interface SavePlayerRankedQueueInput {
  playerId: number;
  queueType: LeagueRankedQueue;
  tier: string;
  division: number | null;
  lp: number;
  rankScore: number;
  wins: number;
  losses: number;
}

export async function savePlayerRankedQueue(input: SavePlayerRankedQueueInput): Promise<void> {
  await db.query(
    `
    INSERT INTO player_ranked_queues (
      player_id,
      queue_type,
      tier,
      division,
      lp,
      rank_score,
      season_wins,
      season_losses,
      last_successful_fetch_at
    )
    VALUES ($1, $2, $3, $4, $5, $6, $7, $8, NOW())
    ON CONFLICT (player_id, queue_type)
    DO UPDATE SET
      tier = EXCLUDED.tier,
      division = EXCLUDED.division,
      lp = EXCLUDED.lp,
      rank_score = EXCLUDED.rank_score,
      season_wins = EXCLUDED.season_wins,
      season_losses = EXCLUDED.season_losses,
      last_successful_fetch_at = NOW()
    `,
    [
      input.playerId,
      input.queueType,
      input.tier,
      input.division,
      input.lp,
      input.rankScore,
      input.wins,
      input.losses,
    ],
  );
}
