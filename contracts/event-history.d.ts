import type { LeaderboardPlayerIdentity, LeaderboardRank } from './leaderboard';

export interface EventHistorySummary {
  id: number;
  name: string;
  game: 'lol' | 'val' | 'tft' | 'rb6' | 'cs2' | 'cod' | 'ow';
  eventType: 'lp' | 'league';
  source: string;
  gameMode: string;
  startsAt: string;
  endsAt: string;
  participantCount: number;
}
export interface EventHistoryResponse {
  events: EventHistorySummary[];
}
export interface EventHistoryStanding {
  player: LeaderboardPlayerIdentity;
  start: LeaderboardRank;
  final: LeaderboardRank;
  penalty: {
    lp: number;
    reason: string | null;
  };
  lpGain: number;
  leaguePoints: number;
  winRate: number;
  record: {
    wins: number;
    losses: number;
    games: number;
  };
}
export interface EventHistoryDetailsResponse {
  event: EventHistorySummary;
  standings: EventHistoryStanding[];
}
