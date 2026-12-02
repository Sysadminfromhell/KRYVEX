import type {
  EventHistoryDetailsResponse,
  EventHistoryResponse,
  EventHistoryStanding,
} from '@kryvex/contracts';
import {
  getEndedEventHistory,
  getEndedEventHistoryEvent,
  getEndedEventHistoryStandings,
  type DbEventHistoryStanding,
} from '../db/event-history';
import { calculateEventScore, compareEventStandings } from '../domain/event-scoring';
import type { EventType } from '../domain/event-config';

function mapStanding(eventId: number, row: DbEventHistoryStanding): EventHistoryStanding {
  if (row.finalTier === null || row.finalLp === null || row.finalRankScore === null) {
    throw new Error(`EVENT_HISTORY_SNAPSHOT_INCOMPLETE:${eventId}:${row.playerId}`);
  }
  const scoring = calculateEventScore({
    wins: row.wins,
    losses: row.losses,
    startRankScore: row.startRankScore,
    currentRankScore: row.finalRankScore,
    lpPenalty: row.lpPenalty,
  });
  return {
    player: {
      id: row.playerId,
      gameName: row.gameName,
      tagLine: row.tagLine,
      region: row.region,
      profileImageUrl: row.profileImageUrl ?? '',
      twitchUsername: row.twitchUsername,
      twitterUsername: row.twitterUsername,
    },
    start: {
      tier: row.startTier,
      division: row.startDivision,
      lp: row.startLp,
      score: row.startRankScore,
    },
    final: {
      tier: row.finalTier,
      division: row.finalDivision,
      lp: row.finalLp,
      score: row.finalRankScore,
    },
    penalty: {
      lp: row.lpPenalty,
      reason: row.penaltyReason,
    },
    lpGain: scoring.lpGain,
    leaguePoints: scoring.leaguePoints,
    winRate: scoring.winRate,
    record: {
      wins: row.wins,
      losses: row.losses,
      games: row.games,
    },
  };
}
function sortStandings(
  standings: EventHistoryStanding[],
  eventType: EventType,
): EventHistoryStanding[] {
  return standings.sort((left, right) =>
    compareEventStandings(
      eventType,
      {
        name: left.player.gameName,
        currentRankScore: left.final.score,
        score: {
          lpGain: left.lpGain,
          leaguePoints: left.leaguePoints,
          winRate: left.winRate,
        },
      },
      {
        name: right.player.gameName,
        currentRankScore: right.final.score,
        score: {
          lpGain: right.lpGain,
          leaguePoints: right.leaguePoints,
          winRate: right.winRate,
        },
      },
    ),
  );
}

export async function getPublicEventHistory(): Promise<EventHistoryResponse> {
  const events = await getEndedEventHistory();

  return {
    events,
  };
}
export async function getPublicEventHistoryDetails(
  eventId: number,
): Promise<EventHistoryDetailsResponse | null> {
  const event = await getEndedEventHistoryEvent(eventId);
  if (!event) {
    return null;
  }
  const rows = await getEndedEventHistoryStandings(eventId);
  const standings = sortStandings(
    rows.map((row) => mapStanding(eventId, row)),
    event.eventType,
  );
  return {
    event,
    standings,
  };
}
