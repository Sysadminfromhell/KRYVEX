import { describe, expect, it } from 'vitest';
import {
  calculateEventScore,
  compareEventStandings,
  type ScoringStanding,
} from '../src/domain/event-scoring';

function standing(
  name: string,
  wins: number,
  losses: number,
  currentRankScore: number,
): ScoringStanding {
  return {
    name,
    currentRankScore,
    score: calculateEventScore({
      wins,
      losses,
      startRankScore: 1000,
      currentRankScore,
      lpPenalty: 0,
    }),
  };
}

describe('Event Scoring', () => {
  it('calculates LP gain with penalties', () => {
    const score = calculateEventScore({
      wins: 5,
      losses: 3,
      startRankScore: 1000,
      currentRankScore: 1150,
      lpPenalty: 25,
    });
    expect(score.lpGain).toBe(125);
    expect(score.leaguePoints).toBe(5);
    expect(score.winRate).toBe(0.625);
  });
  it('handles players without matches', () => {
    const score = calculateEventScore({
      wins: 0,
      losses: 0,
      startRankScore: 1000,
      currentRankScore: 1000,
      lpPenalty: 0,
    });
    expect(score.leaguePoints).toBe(0);
    expect(score.winRate).toBe(0);
  });
  it('ranks LP events by LP gain', () => {
    const alpha = standing('Alpha', 4, 2, 1200);
    const bravo = standing('Bravo', 8, 1, 1100);
    const sorted = [bravo, alpha].sort((a, b) => compareEventStandings('lp', a, b));
    expect(sorted[0].name).toBe('Alpha');
  });
  it('ranks League events by league points', () => {
    const alpha = standing('Alpha', 7, 5, 1100);
    const bravo = standing('Bravo', 5, 0, 1300);
    const sorted = [bravo, alpha].sort((a, b) => compareEventStandings('league', a, b));
    expect(sorted[0].name).toBe('Alpha');
  });
  it('uses win rate as League tie-breaker', () => {
    const alpha = standing('Alpha', 5, 5, 1300);
    const bravo = standing('Bravo', 5, 2, 1100);
    const sorted = [alpha, bravo].sort((a, b) => compareEventStandings('league', a, b));
    expect(sorted[0].name).toBe('Bravo');
  });
  it('does not use LP for League rankings', () => {
    const alpha = standing('Alpha', 3, 1, 1500);
    const bravo = standing('Bravo', 4, 3, 1000);
    expect(compareEventStandings('league', alpha, bravo)).toBeGreaterThan(0);
  });
});
