import type { EventType } from './event-config';
export interface ScoringInput {
  wins: number;
  losses: number;
  startRankScore: number;
  currentRankScore: number;
  lpPenalty: number;
}
export interface ScoringResult {
  lpGain: number;
  leaguePoints: number;
  winRate: number;
}
export interface ScoringStanding {
  name: string;
  score: ScoringResult;
  currentRankScore: number;
}

export function calculateEventScore(input: ScoringInput): ScoringResult {
  const games = input.wins + input.losses;

  return {
    lpGain: input.currentRankScore - input.startRankScore - input.lpPenalty,

    leaguePoints: input.wins,

    winRate: games > 0 ? input.wins / games : 0,
  };
}
export function compareEventStandings(
  eventType: EventType,
  a: ScoringStanding,
  b: ScoringStanding,
): number {
  if (eventType === 'league') {
    if (a.score.leaguePoints !== b.score.leaguePoints) {
      return b.score.leaguePoints - a.score.leaguePoints;
    }
    if (a.score.winRate !== b.score.winRate) {
      return b.score.winRate - a.score.winRate;
    }
  } else {
    if (a.score.lpGain !== b.score.lpGain) {
      return b.score.lpGain - a.score.lpGain;
    }
    if (a.currentRankScore !== b.currentRankScore) {
      return b.currentRankScore - a.currentRankScore;
    }
  }
  return a.name.localeCompare(b.name);
}
