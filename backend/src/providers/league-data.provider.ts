import type { SummonerMatch, SummonerProfile } from './league-data.types';
import type { LeagueRankedQueue } from '../domain/league-queues';

interface LeagueDataRateLimitBucket {
  limit: number;
  count: number | null;
  windowSeconds: number;
}
export interface LeagueDataRateLimitStatus {
  buckets: LeagueDataRateLimitBucket[];
  restricted: boolean;
}
export interface LeagueDataProvider {
  readonly name: string;
  readonly maxRecentMatches?: number;
  connect(): Promise<void>;
  disconnect(): Promise<void>;
  getSummonerProfile(gameName: string, tagLine: string, region: string): Promise<SummonerProfile>;
  getRecentMatches(
    gameName: string,
    tagLine: string,
    region: string,
    limit?: number,
  ): Promise<SummonerMatch[]>;
  getRecentMatchesForQueue?(
    gameName: string,
    tagLine: string,
    region: string,
    queue: LeagueRankedQueue,
    limit?: number,
  ): Promise<SummonerMatch[]>;
  getRateLimitStatus?(): LeagueDataRateLimitStatus | null;
}
