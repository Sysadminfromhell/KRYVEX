export const LEAGUE_RANKED_QUEUES = ['SOLORANKED', 'FLEXRANKED'] as const;
export type LeagueRankedQueue = (typeof LEAGUE_RANKED_QUEUES)[number];
export type LeagueEventGameMode = 'ranked_solo' | 'ranked_flex' | 'ranked_combined';

export function isLeagueRankedQueue(value: string): value is LeagueRankedQueue {
  return LEAGUE_RANKED_QUEUES.some((queue) => queue === value);
}
export function getLeagueEventQueues(gameMode: LeagueEventGameMode): readonly LeagueRankedQueue[] {
  switch (gameMode) {
    case 'ranked_solo':
      return ['SOLORANKED'];
    case 'ranked_flex':
      return ['FLEXRANKED'];
    case 'ranked_combined':
      return LEAGUE_RANKED_QUEUES;
  }
}
