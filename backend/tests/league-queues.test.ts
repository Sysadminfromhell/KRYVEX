import { describe, expect, it } from 'vitest';
import { getLeagueEventQueues, isLeagueRankedQueue } from '../src/domain/league-queues';

describe('League Ranked Queues', () => {
  it('accepts Solo/Duo and Flex', () => {
    expect(isLeagueRankedQueue('SOLORANKED')).toBe(true);
    expect(isLeagueRankedQueue('FLEXRANKED')).toBe(true);
  });
  it('rejects other queues', () => {
    expect(isLeagueRankedQueue('ARENA')).toBe(false);
    expect(isLeagueRankedQueue('NORMAL')).toBe(false);
  });
  it('combines both ranked queues', () => {
    expect(getLeagueEventQueues('ranked_combined')).toEqual(['SOLORANKED', 'FLEXRANKED']);
  });
  it('supports individual ranked queues', () => {
    expect(getLeagueEventQueues('ranked_solo')).toEqual(['SOLORANKED']);
    expect(getLeagueEventQueues('ranked_flex')).toEqual(['FLEXRANKED']);
  });
});
