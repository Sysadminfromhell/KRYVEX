import type { SummonerMatch } from '../providers/league-data.types';
import type { LeagueRankedQueue } from '../domain/league-queues';

const MATCH_FETCH_LIMITS = [5, 20, 50, 100] as const;
const DEFAULT_MAX_MATCH_FETCH_LIMIT = 100;

function getMatchFetchLimits(maxFetchLimit: number): number[] {
  const normalizedMax = Number.isFinite(maxFetchLimit)
    ? Math.min(DEFAULT_MAX_MATCH_FETCH_LIMIT, Math.max(1, Math.trunc(maxFetchLimit)))
    : DEFAULT_MAX_MATCH_FETCH_LIMIT;
  const limits: number[] = MATCH_FETCH_LIMITS.filter((limit) => limit <= normalizedMax);
  if (!limits.includes(normalizedMax)) {
    limits.push(normalizedMax);
  }
  return limits.sort((a, b) => a - b);
}

export interface MatchSyncCursor {
  providerMatchId: string;
  gameCreatedAt: string;
}
export interface IncrementalMatchSyncResult {
  matches: SummonerMatch[];
  requestedLimit: number;
  anchorReached: boolean;
}
export interface RankedMatchSyncResult {
  matches: SummonerMatch[];
  byQueue: Partial<Record<LeagueRankedQueue, IncrementalMatchSyncResult>>;
  anchorReached: boolean;
}

type MatchFetcher = (limit: number) => Promise<SummonerMatch[]>;
export async function fetchIncrementalMatches(
  fetchMatches: MatchFetcher,
  eventStartsAt: string,
  cursor: MatchSyncCursor | null,
  maxFetchLimit: number = DEFAULT_MAX_MATCH_FETCH_LIMIT,
): Promise<IncrementalMatchSyncResult> {
  const eventStartTimestamp = new Date(eventStartsAt).getTime();
  if (!Number.isFinite(eventStartTimestamp)) {
    throw new Error('Invalid event start timestamp');
  }
  const collectedMatches = new Map<string, SummonerMatch>();
  const fetchLimits = getMatchFetchLimits(maxFetchLimit);
  let requestedLimit = fetchLimits[0];
  for (const limit of fetchLimits) {
    requestedLimit = limit;
    const matches = await fetchMatches(limit);
    for (const match of matches) {
      collectedMatches.set(match.id, match);
    }
    if (matches.length === 0) {
      return {
        matches: [],
        requestedLimit,
        anchorReached: true,
      };
    }
    const cursorIdReached =
      cursor !== null && matches.some((match) => match.id === cursor.providerMatchId);
    const cursorTimestamp = cursor === null ? null : new Date(cursor.gameCreatedAt).getTime();
    const cursorTimestampReached =
      cursorTimestamp !== null &&
      Number.isFinite(cursorTimestamp) &&
      matches.some((match) => new Date(match.createdAt).getTime() <= cursorTimestamp);
    const eventStartReached = matches.some(
      (match) => new Date(match.createdAt).getTime() <= eventStartTimestamp,
    );
    if (cursorIdReached || cursorTimestampReached || eventStartReached) {
      return {
        matches: [...collectedMatches.values()],
        requestedLimit,
        anchorReached: true,
      };
    }
  }
  return {
    matches: [...collectedMatches.values()],
    requestedLimit,
    anchorReached: false,
  };
}
export async function fetchIncrementalRankedMatches(
  queues: readonly LeagueRankedQueue[],
  fetchMatches: (queue: LeagueRankedQueue, limit: number) => Promise<SummonerMatch[]>,
  eventStartsAt: string,
  cursors: Partial<Record<LeagueRankedQueue, MatchSyncCursor | null>>,
  maxFetchLimit = DEFAULT_MAX_MATCH_FETCH_LIMIT,
): Promise<RankedMatchSyncResult> {
  const byQueue: RankedMatchSyncResult['byQueue'] = {};
  const collected = new Map<string, SummonerMatch>();
  for (const queue of queues) {
    const result = await fetchIncrementalMatches(
      async (limit) => {
        const matches = await fetchMatches(queue, limit);

        if (matches.some((match) => match.gameType !== queue)) {
          throw new Error(`Provider returned matches outside queue ${queue}`);
        }
        return matches;
      },
      eventStartsAt,
      cursors[queue] ?? null,
      maxFetchLimit,
    );
    byQueue[queue] = result;
    for (const match of result.matches) {
      collected.set(match.id, match);
    }
  }
  return {
    matches: [...collected.values()].sort(
      (a, b) => new Date(a.createdAt).getTime() - new Date(b.createdAt).getTime(),
    ),
    byQueue,
    anchorReached: queues.every((queue) => byQueue[queue]?.anchorReached === true),
  };
}
