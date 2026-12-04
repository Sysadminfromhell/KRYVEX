import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { refreshPlayer, refreshPlayersForSnapshot } from '../src/services/player-refresh.service';
import type { Player } from '../src/db/players';
import type { LeagueDataProvider } from '../src/providers/league-data.provider';
import type { SummonerProfile } from '../src/providers/league-data.types';

const mocks = vi.hoisted(() => ({
  markPlayerFetchAttempt: vi.fn(),
  savePlayerCacheError: vi.fn(),
  savePlayerCacheSuccess: vi.fn(),
  recordLpRankObservation: vi.fn(),
  recordLpProviderHistoryObservations: vi.fn(),
  getActiveEvent: vi.fn(),
  getEventParticipant: vi.fn(),
  getLatestEventMatchCursor: vi.fn(),
  updateEventAfterPlayerRefresh: vi.fn(),
  getLeagueDataProvider: vi.fn(),
  getLeaderboardPlayer: vi.fn(),
  loadLeaderboardFromDatabase: vi.fn(),
  refreshLeaderboardPlayer: vi.fn(),
  setLeaderboardPlayerError: vi.fn(),
  broadcastLiveUpdate: vi.fn(),
  broadcastLeagueDataProviderHealth: vi.fn(),
  savePlayerRankedQueue: vi.fn(),
  getQueueRankSnapshot: vi.fn(),
}));
vi.mock('../src/db/player-cache', () => ({
  markPlayerFetchAttempt: mocks.markPlayerFetchAttempt,
  savePlayerCacheError: mocks.savePlayerCacheError,
  savePlayerCacheSuccess: mocks.savePlayerCacheSuccess,
}));
vi.mock('../src/db/lp-reconciliation', () => ({
  recordLpProviderHistoryObservations: mocks.recordLpProviderHistoryObservations,
  recordLpRankObservation: mocks.recordLpRankObservation,
}));
vi.mock('../src/db/events', () => ({
  getActiveEvent: mocks.getActiveEvent,
  getEventParticipant: mocks.getEventParticipant,
  getLatestEventMatchCursor: mocks.getLatestEventMatchCursor,
}));
vi.mock('../src/db/event-refresh', () => ({
  updateEventAfterPlayerRefresh: mocks.updateEventAfterPlayerRefresh,
}));
vi.mock('../src/services/league-data.service', () => ({
  getLeagueDataProvider: mocks.getLeagueDataProvider,
}));
vi.mock('../src/services/leaderboard.service', () => ({
  getLeaderboardPlayer: mocks.getLeaderboardPlayer,
  loadLeaderboardFromDatabase: mocks.loadLeaderboardFromDatabase,
  refreshLeaderboardPlayer: mocks.refreshLeaderboardPlayer,
  setLeaderboardPlayerError: mocks.setLeaderboardPlayerError,
}));
vi.mock('../src/services/live-update.service', () => ({
  broadcastLiveUpdate: mocks.broadcastLiveUpdate,
}));
vi.mock('../src/services/league-data.service', () => ({
  getLeagueDataProvider: mocks.getLeagueDataProvider,
  broadcastLeagueDataProviderHealth: mocks.broadcastLeagueDataProviderHealth,
}));
vi.mock('../src/db/player-ranked-queues', () => ({
  savePlayerRankedQueue: mocks.savePlayerRankedQueue,
}));
vi.mock('../src/db/event-rank-snapshots', () => ({
  getQueueRankSnapshot: mocks.getQueueRankSnapshot,
}));

const player: Player = {
  id: 1,
  gameName: 'TestPlayer',
  tagLine: 'EUW',
  region: 'EUW',
  twitchUsername: null,
  twitterUsername: null,
  enabled: true,
  createdAt: '2026-01-01T00:00:00.000Z',
  updatedAt: '2026-01-01T00:00:00.000Z',
};
const profile: SummonerProfile = {
  gameName: player.gameName,
  tagLine: player.tagLine,
  profileImageUrl: '',
  queues: [
    {
      gameType: 'SOLORANKED',
      tier: 'GOLD',
      division: 2,
      lp: 50,
      wins: 10,
      losses: 8,
    },
  ],
  lpHistory: [
    {
      createdAt: '2026-09-02T18:35:00.000Z',
      tier: 'GOLD',
      division: 2,
      lp: 50,
    },
  ],
};

function mockProvider(
  getSummonerProfile: LeagueDataProvider['getSummonerProfile'],
  getRecentMatches: LeagueDataProvider['getRecentMatches'],
  name = 'test',
  maxRecentMatches = 100,
  getRecentMatchesForQueue?: NonNullable<LeagueDataProvider['getRecentMatchesForQueue']>,
): void {
  const queueFetcher =
    getRecentMatchesForQueue ??
    (async (
      gameName: string,
      tagLine: string,
      region: string,
      queue: 'SOLORANKED' | 'FLEXRANKED',
      limit = 20,
    ) => {
      const matches = await getRecentMatches(gameName, tagLine, region, limit);

      return matches.filter((match) => match.gameType === queue);
    });
  mocks.getLeagueDataProvider.mockResolvedValue({
    name,
    maxRecentMatches,
    connect: vi.fn(),
    disconnect: vi.fn(),
    getSummonerProfile,
    getRecentMatches,
    getRecentMatchesForQueue: queueFetcher,
  } satisfies LeagueDataProvider);
}
function mockActiveEventParticipant(): void {
  mocks.getActiveEvent.mockResolvedValue({
    id: 10,
    game: 'lol',
    eventType: 'lp',
    source: 'auto',
    gameMode: 'ranked_solo',
    name: 'Test Event',
    startsAt: '2026-09-01T18:00:00.000Z',
    endsAt: '2026-09-03T18:00:00.000Z',
    status: 'active',
    createdAt: '2026-09-01T00:00:00.000Z',
    updatedAt: '2026-09-01T00:00:00.000Z',
  });
  mocks.getEventParticipant.mockResolvedValue({
    id: 100,
    eventId: 10,
    playerId: player.id,
    snapshotCapturedAt: '2026-09-01T18:00:00.000Z',
  });
  mocks.getLatestEventMatchCursor.mockResolvedValue(null);
}

beforeEach(() => {
  vi.clearAllMocks();
  mocks.markPlayerFetchAttempt.mockResolvedValue(undefined);
  mocks.savePlayerCacheError.mockResolvedValue(undefined);
  mocks.savePlayerCacheSuccess.mockResolvedValue(undefined);
  mocks.recordLpRankObservation.mockResolvedValue(true);
  mocks.recordLpProviderHistoryObservations.mockResolvedValue(0);
  mocks.getActiveEvent.mockResolvedValue(null);
  mocks.getLatestEventMatchCursor.mockResolvedValue(null);
  mocks.loadLeaderboardFromDatabase.mockResolvedValue(undefined);
  mocks.refreshLeaderboardPlayer.mockResolvedValue(undefined);
  vi.spyOn(console, 'log').mockImplementation(() => {});
  vi.spyOn(console, 'warn').mockImplementation(() => {});
  vi.spyOn(console, 'error').mockImplementation(() => {});
  mocks.getQueueRankSnapshot.mockImplementation(
    async (eventParticipantId: number, queueType: string) => ({
      eventParticipantId,
      queueType,
      startRankScore: queueType === 'SOLORANKED' ? 1450 : 1475,
      endRankScore: null,
      lastResolvedRankScore: queueType === 'SOLORANKED' ? 1450 : 1475,
      startCapturedAt: '2026-09-01T18:00:00.000Z',
      endCapturedAt: null,
    }),
  );
});
afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
});
describe('refreshPlayer provider reliability', () => {
  it('passes synchronized matches to the event refresh', async () => {
    const recentMatches = [
      {
        id: 'match-1',
        createdAt: '2026-09-02T18:00:00.000Z',
        gameType: 'SOLORANKED',
        durationSeconds: 1800,
        championId: 266,
        champion: 'Aatrox',
        position: 'TOP',
        items: [],
        damageToChampions: 20000,
        kills: 5,
        deaths: 3,
        assists: 7,
        laneCs: 180,
        jungleCs: 0,
        cs: 180,
        result: 'WIN' as const,
      },
    ];
    const getRecentMatches = vi.fn().mockResolvedValue(recentMatches);
    const getRecentMatchesForQueue = vi.fn().mockResolvedValue(recentMatches);
    mockProvider(
      vi.fn().mockResolvedValue(profile),
      getRecentMatches,
      'test',
      100,
      getRecentMatchesForQueue,
    );
    mocks.getActiveEvent.mockResolvedValue({
      id: 10,
      name: 'Test Event',
      startsAt: '2026-09-01T18:00:00.000Z',
      endsAt: '2026-09-03T18:00:00.000Z',
      status: 'active',
      game: 'lol',
      eventType: 'lp',
      source: 'auto',
      gameMode: 'ranked_solo',
      createdAt: '2026-09-01T00:00:00.000Z',
      updatedAt: '2026-09-01T00:00:00.000Z',
    });
    mocks.getEventParticipant.mockResolvedValue({
      id: 100,
      eventId: 10,
      playerId: player.id,
      snapshotCapturedAt: '2026-09-01T18:00:00.000Z',
    });
    mocks.getLatestEventMatchCursor.mockResolvedValue({
      providerMatchId: 'match-1',
      gameCreatedAt: '2026-09-02T18:00:00.000Z',
    });
    mocks.updateEventAfterPlayerRefresh.mockResolvedValue({
      newMatches: 1,
    });
    mocks.getLeaderboardPlayer.mockReturnValue(null);
    const result = await refreshPlayer(player);
    if (!result) {
      console.error('PLAYER REFRESH ERROR:', mocks.savePlayerCacheError.mock.calls);
      console.error('QUEUE FETCH CALLS:', getRecentMatchesForQueue.mock.calls);
      console.error('EVENT REFRESH CALLS:', mocks.updateEventAfterPlayerRefresh.mock.calls);
    }
    expect(result).toBe(true);
    expect(mocks.updateEventAfterPlayerRefresh).toHaveBeenCalledTimes(1);
    expect(mocks.recordLpRankObservation).toHaveBeenCalledWith(
      100,
      'SOLORANKED',
      1450,
      expect.any(Date),
      true,
    );
    expect(result).toBe(true);
    expect(getRecentMatchesForQueue).toHaveBeenCalledTimes(1);
    expect(getRecentMatches).not.toHaveBeenCalled();
    expect(mocks.broadcastLeagueDataProviderHealth).toHaveBeenCalledTimes(1);
    expect(getRecentMatchesForQueue).toHaveBeenCalledWith(
      player.gameName,
      player.tagLine,
      player.region,
      'SOLORANKED',
      5,
    );
    expect(mocks.updateEventAfterPlayerRefresh).toHaveBeenCalledWith(
      100,
      'SOLORANKED',
      '2026-09-01T18:00:00.000Z',
      '2026-09-03T18:00:00.000Z',
      recentMatches,
      {
        advanceSyncAnchor: true,
      },
    );
  });
  it('stores only provider history observations inside the event window', async () => {
    mockActiveEventParticipant();
    const historyProfile: SummonerProfile = {
      ...profile,
      lpHistory: [
        {
          createdAt: '2026-08-31T18:00:00.000Z',
          tier: 'GOLD',
          division: 2,
          lp: 40,
        },
        {
          createdAt: '2026-09-02T18:35:00.000Z',
          tier: 'GOLD',
          division: 2,
          lp: 50,
        },
        {
          createdAt: '2026-09-04T18:00:00.000Z',
          tier: 'GOLD',
          division: 2,
          lp: 60,
        },
      ],
    };
    mockProvider(vi.fn().mockResolvedValue(historyProfile), vi.fn().mockResolvedValue([]));
    mocks.updateEventAfterPlayerRefresh.mockResolvedValue({
      newMatches: 0,
    });
    mocks.getLeaderboardPlayer.mockReturnValue(null);
    const result = await refreshPlayer(player);
    expect(result).toBe(true);
    expect(mocks.recordLpProviderHistoryObservations).toHaveBeenCalledTimes(1);
    expect(mocks.recordLpProviderHistoryObservations).toHaveBeenCalledWith(100, [
      {
        rankScore: 1450,
        observedAt: new Date('2026-09-02T18:35:00.000Z'),
      },
    ]);
  });
  it('saves Solo/Duo and Flex ranked data separately', async () => {
    const profileWithFlex = {
      ...profile,
      queues: [
        ...profile.queues,
        {
          gameType: 'FLEXRANKED',
          tier: 'GOLD',
          division: 2,
          lp: 75,
          wins: 24,
          losses: 18,
        },
      ],
    };
    mockProvider(vi.fn().mockResolvedValue(profileWithFlex), vi.fn().mockResolvedValue([]));
    const result = await refreshPlayer(player);
    expect(result).toBe(true);
    expect(mocks.savePlayerRankedQueue).toHaveBeenCalledTimes(2);
    expect(mocks.savePlayerRankedQueue).toHaveBeenCalledWith(
      expect.objectContaining({
        playerId: player.id,
        queueType: 'SOLORANKED',
      }),
    );
    expect(mocks.savePlayerRankedQueue).toHaveBeenCalledWith(
      expect.objectContaining({
        playerId: player.id,
        queueType: 'FLEXRANKED',
        tier: 'GOLD',
        lp: 75,
        wins: 24,
        losses: 18,
      }),
    );
  });
  it('ignores invalid provider history entries and warns without failing refresh', async () => {
    mockActiveEventParticipant();
    const historyProfile: SummonerProfile = {
      ...profile,
      lpHistory: [
        {
          createdAt: 'invalid',
          tier: 'GOLD',
          division: 2,
          lp: 50,
        },
        {
          createdAt: '2026-09-02T18:35:00.000Z',
          tier: 'UNKNOWN',
          division: 2,
          lp: 50,
        },
      ],
    };
    mockProvider(vi.fn().mockResolvedValue(historyProfile), vi.fn().mockResolvedValue([]));
    mocks.updateEventAfterPlayerRefresh.mockResolvedValue({
      newMatches: 0,
    });
    mocks.getLeaderboardPlayer.mockReturnValue(null);
    const result = await refreshPlayer(player);
    expect(result).toBe(true);
    expect(mocks.recordLpProviderHistoryObservations).toHaveBeenCalledWith(100, []);
    expect(console.warn).toHaveBeenCalledTimes(2);
  });
  it('records a non-forced rank observation when no new matches were discovered', async () => {
    mockActiveEventParticipant();
    const getRecentMatches = vi.fn().mockResolvedValue([]);
    mockProvider(vi.fn().mockResolvedValue(profile), getRecentMatches);
    mocks.updateEventAfterPlayerRefresh.mockResolvedValue({
      newMatches: 0,
    });
    mocks.getLeaderboardPlayer.mockReturnValue(null);
    const result = await refreshPlayer(player);
    expect(result).toBe(true);
    expect(mocks.recordLpRankObservation).toHaveBeenCalledTimes(1);
    expect(mocks.recordLpRankObservation).toHaveBeenCalledWith(
      100,
      'SOLORANKED',
      1450,
      expect.any(Date),
      false,
    );
  });
  it('fails cleanly when the profile request times out', async () => {
    vi.useFakeTimers();
    mockProvider(() => new Promise(() => {}), vi.fn());
    const result = refreshPlayer(player);
    await vi.advanceTimersByTimeAsync(15_000);
    await expect(result).resolves.toBe(false);
    expect(mocks.savePlayerCacheError).toHaveBeenCalledWith(
      player.id,
      'Provider profile request timed out after 15000ms',
    );
    expect(mocks.setLeaderboardPlayerError).toHaveBeenCalledWith(
      player.id,
      'Provider profile request timed out after 15000ms',
    );
  });
  it('fails cleanly when the match request times out', async () => {
    vi.useFakeTimers();
    mockActiveEventParticipant();
    mockProvider(vi.fn().mockResolvedValue(profile), () => new Promise(() => {}));
    const result = refreshPlayer(player);
    await vi.advanceTimersByTimeAsync(0);
    await vi.advanceTimersByTimeAsync(15_000);
    await expect(result).resolves.toBe(false);
    expect(mocks.savePlayerCacheError).toHaveBeenCalledWith(
      player.id,
      'Provider SOLORANKED match request timed out after 15000ms',
    );
    expect(mocks.setLeaderboardPlayerError).toHaveBeenCalledWith(
      player.id,
      'Provider SOLORANKED match request timed out after 15000ms',
    );
  });
  it('allows longer match requests for the Riot provider', async () => {
    vi.useFakeTimers();
    mockActiveEventParticipant();
    mockProvider(vi.fn().mockResolvedValue(profile), () => new Promise(() => {}), 'riot');
    const result = refreshPlayer(player);
    await vi.advanceTimersByTimeAsync(0);
    await vi.advanceTimersByTimeAsync(120_000);
    await expect(result).resolves.toBe(false);
    expect(mocks.savePlayerCacheError).toHaveBeenCalledWith(
      player.id,
      'Provider SOLORANKED match request timed out after 120000ms',
    );
    expect(mocks.setLeaderboardPlayerError).toHaveBeenCalledWith(
      player.id,
      'Provider SOLORANKED match request timed out after 120000ms',
    );
  });
  it('does not request match history when no event is active', async () => {
    const getRecentMatches = vi.fn();
    mockProvider(vi.fn().mockResolvedValue(profile), getRecentMatches);
    mocks.getActiveEvent.mockResolvedValue(null);
    mocks.getLeaderboardPlayer.mockReturnValue(null);
    const result = await refreshPlayer(player);
    expect(result).toBe(true);
    expect(getRecentMatches).not.toHaveBeenCalled();
    expect(mocks.getEventParticipant).not.toHaveBeenCalled();
    expect(mocks.getLatestEventMatchCursor).not.toHaveBeenCalled();
    expect(mocks.updateEventAfterPlayerRefresh).not.toHaveBeenCalled();
    expect(mocks.recordLpProviderHistoryObservations).not.toHaveBeenCalled();
    expect(mocks.savePlayerCacheSuccess).toHaveBeenCalledTimes(1);
    expect(mocks.loadLeaderboardFromDatabase).toHaveBeenCalledTimes(1);
    expect(mocks.broadcastLeagueDataProviderHealth).toHaveBeenCalledTimes(1);
  });
  it('expands the match backfill until the stored cursor is reached', async () => {
    const firstBatch = [
      {
        id: 'match-3',
        createdAt: '2026-09-08T20:00:00.000Z',
        gameType: 'SOLORANKED' as const,
        durationSeconds: 1800,
        championId: 266,
        champion: 'Aatrox',
        position: 'TOP',
        items: [],
        damageToChampions: 20000,
        kills: 5,
        deaths: 3,
        assists: 7,
        laneCs: 180,
        jungleCs: 0,
        cs: 180,
        result: 'WIN' as const,
      },
      {
        id: 'match-2',
        createdAt: '2026-09-08T19:30:00.000Z',
        gameType: 'SOLORANKED' as const,
        durationSeconds: 1800,
        championId: 266,
        champion: 'Aatrox',
        position: 'TOP',
        items: [],
        damageToChampions: 20000,
        kills: 5,
        deaths: 3,
        assists: 7,
        laneCs: 180,
        jungleCs: 0,
        cs: 180,
        result: 'WIN' as const,
      },
    ];
    const secondBatch = [
      ...firstBatch,
      {
        id: 'match-1',
        createdAt: '2026-09-08T18:00:00.000Z',
        gameType: 'SOLORANKED' as const,
        durationSeconds: 1800,
        championId: 266,
        champion: 'Aatrox',
        position: 'TOP',
        items: [],
        damageToChampions: 20000,
        kills: 5,
        deaths: 3,
        assists: 7,
        laneCs: 180,
        jungleCs: 0,
        cs: 180,
        result: 'WIN' as const,
      },
    ];
    const getRecentMatches = vi.fn(
      async (_gameName: string, _tagLine: string, _region: string, limit: number = 20) => {
        if (limit === 5) {
          return firstBatch;
        }
        return secondBatch;
      },
    );
    mockActiveEventParticipant();
    mocks.getLatestEventMatchCursor.mockResolvedValue({
      providerMatchId: 'match-1',
      gameCreatedAt: '2026-09-08T18:00:00.000Z',
    });
    mocks.updateEventAfterPlayerRefresh.mockResolvedValue({
      newMatches: 2,
    });
    mocks.getLeaderboardPlayer.mockReturnValue(null);
    mockProvider(vi.fn().mockResolvedValue(profile), getRecentMatches);
    const result = await refreshPlayer(player);
    expect(result).toBe(true);
    expect(getRecentMatches.mock.calls).toEqual([
      [player.gameName, player.tagLine, player.region, 5],
      [player.gameName, player.tagLine, player.region, 20],
    ]);
    expect(mocks.updateEventAfterPlayerRefresh).toHaveBeenCalledWith(
      100,
      'SOLORANKED',
      '2026-09-01T18:00:00.000Z',
      '2026-09-03T18:00:00.000Z',
      secondBatch,
      {
        advanceSyncAnchor: true,
      },
    );
  });
  it('keeps the player refresh successful when the backfill anchor cannot be reached', async () => {
    const getRecentMatches = vi.fn(
      async (_gameName: string, _tagLine: string, _region: string, limit: number = 20) =>
        Array.from({ length: limit }, (_, index) => ({
          id: `match-${index}`,
          createdAt: '2026-09-08T20:00:00.000Z',
          gameType: 'SOLORANKED' as const,
          durationSeconds: 1800,
          championId: 266,
          champion: 'Aatrox',
          position: 'TOP',
          items: [],
          damageToChampions: 20000,
          kills: 5,
          deaths: 3,
          assists: 7,
          laneCs: 180,
          jungleCs: 0,
          cs: 180,
          result: 'WIN' as const,
        })),
    );
    mockActiveEventParticipant();
    mocks.getLatestEventMatchCursor.mockResolvedValue({
      providerMatchId: 'old-match',
      gameCreatedAt: '2026-09-01T19:00:00.000Z',
    });
    mockProvider(vi.fn().mockResolvedValue(profile), getRecentMatches, 'opgg', 20);
    const result = await refreshPlayer(player);
    expect(result).toBe(true);
    expect(getRecentMatches.mock.calls).toEqual([
      [player.gameName, player.tagLine, player.region, 5],
      [player.gameName, player.tagLine, player.region, 20],
    ]);
    expect(mocks.updateEventAfterPlayerRefresh).toHaveBeenCalledTimes(1);
    const eventRefreshCall = mocks.updateEventAfterPlayerRefresh.mock.calls[0];
    expect(eventRefreshCall?.[4]).toHaveLength(20);
    expect(eventRefreshCall?.[5]).toEqual({
      advanceSyncAnchor: false,
    });
    expect(mocks.savePlayerCacheError).not.toHaveBeenCalled();
    expect(mocks.setLeaderboardPlayerError).not.toHaveBeenCalled();
    expect(mocks.refreshLeaderboardPlayer).toHaveBeenCalledWith(10, player.id);
    expect(mocks.loadLeaderboardFromDatabase).not.toHaveBeenCalled();
    expect(mocks.broadcastLeagueDataProviderHealth).toHaveBeenCalledTimes(1);
  });
  it('fails a snapshot refresh when the backfill anchor cannot be reached', async () => {
    const getRecentMatches = vi.fn(
      async (_gameName: string, _tagLine: string, _region: string, limit: number = 20) =>
        Array.from({ length: limit }, (_, index) => ({
          id: `match-${index}`,
          createdAt: '2026-09-08T20:00:00.000Z',
          gameType: 'SOLORANKED' as const,
          durationSeconds: 1800,
          championId: 266,
          champion: 'Aatrox',
          position: 'TOP',
          items: [],
          damageToChampions: 20000,
          kills: 5,
          deaths: 3,
          assists: 7,
          laneCs: 180,
          jungleCs: 0,
          cs: 180,
          result: 'WIN' as const,
        })),
    );
    mockActiveEventParticipant();
    mocks.getLatestEventMatchCursor.mockResolvedValue({
      providerMatchId: 'old-match',
      gameCreatedAt: '2026-09-01T19:00:00.000Z',
    });
    mockProvider(vi.fn().mockResolvedValue(profile), getRecentMatches, 'opgg', 20);
    const failedPlayers = await refreshPlayersForSnapshot([player]);
    expect(failedPlayers).toEqual([player]);
    expect(getRecentMatches.mock.calls).toEqual([
      [player.gameName, player.tagLine, player.region, 5],
      [player.gameName, player.tagLine, player.region, 20],
    ]);
    expect(mocks.updateEventAfterPlayerRefresh).not.toHaveBeenCalled();
    expect(mocks.savePlayerCacheError).toHaveBeenCalledWith(
      player.id,
      'SOLORANKED: match backfill limit reached before sync anchor (20 matches)',
    );
    expect(mocks.loadLeaderboardFromDatabase).not.toHaveBeenCalled();
    expect(mocks.broadcastLeagueDataProviderHealth).toHaveBeenCalledTimes(1);
  });
  it('refreshes a Flex-only player without requiring Solo rank', async () => {
    const flexProfile: SummonerProfile = {
      ...profile,
      queues: [
        {
          gameType: 'FLEXRANKED',
          tier: 'PLATINUM',
          division: 3,
          lp: 75,
          wins: 30,
          losses: 20,
        },
      ],
      lpHistory: [],
    };
    mockProvider(vi.fn().mockResolvedValue(flexProfile), vi.fn().mockResolvedValue([]));
    mockActiveEventParticipant();
    mocks.getActiveEvent.mockResolvedValue({
      id: 10,
      name: 'Flex Event',
      game: 'lol',
      eventType: 'league',
      source: 'auto',
      gameMode: 'ranked_flex',
      startsAt: '2026-09-01T18:00:00.000Z',
      endsAt: '2026-09-03T18:00:00.000Z',
      status: 'active',
    });
    mocks.updateEventAfterPlayerRefresh.mockResolvedValue({
      newMatches: 0,
    });
    const result = await refreshPlayer(player);
    expect(result).toBe(true);
    expect(mocks.savePlayerRankedQueue).toHaveBeenCalledWith(
      expect.objectContaining({
        queueType: 'FLEXRANKED',
        tier: 'PLATINUM',
        lp: 75,
      }),
    );
    expect(mocks.savePlayerCacheSuccess).toHaveBeenCalledWith(
      expect.objectContaining({
        rankScore: null,
        tier: null,
      }),
    );
    expect(mocks.updateEventAfterPlayerRefresh).toHaveBeenCalledWith(
      100,
      'FLEXRANKED',
      expect.any(String),
      expect.anything(),
      [],
      expect.objectContaining({
        advanceSyncAnchor: true,
      }),
    );
    expect(mocks.recordLpProviderHistoryObservations).not.toHaveBeenCalled();
    expect(mocks.recordLpRankObservation).toHaveBeenCalledWith(
      100,
      'FLEXRANKED',
      expect.any(Number),
      expect.any(Date),
      false,
    );
  });
  it('synchronizes Solo and Flex independently in Combined events', async () => {
    mockActiveEventParticipant();
    mocks.getActiveEvent.mockResolvedValue({
      id: 10,
      name: 'Combined Event',
      game: 'lol',
      eventType: 'league',
      source: 'auto',
      gameMode: 'ranked_combined',
      startsAt: '2026-09-01T18:00:00.000Z',
      endsAt: '2026-09-03T18:00:00.000Z',
      status: 'active',
    });
    const combinedProfile: SummonerProfile = {
      ...profile,
      queues: [
        ...profile.queues,
        {
          gameType: 'FLEXRANKED',
          tier: 'GOLD',
          division: 2,
          lp: 75,
          wins: 20,
          losses: 10,
        },
      ],
    };
    const queueFetcher = vi.fn(
      async (
        _gameName: string,
        _tagLine: string,
        _region: string,
        queue: 'SOLORANKED' | 'FLEXRANKED',
        _limit?: number,
      ) => [
        {
          id: queue === 'SOLORANKED' ? 'solo-1' : 'flex-1',
          createdAt: '2026-09-01T18:00:00.000Z',
          gameType: queue,
          durationSeconds: 1800,
          championId: 266,
          champion: 'Aatrox',
          position: 'TOP',
          items: [],
          damageToChampions: 10000,
          kills: 5,
          deaths: 2,
          assists: 8,
          laneCs: 150,
          jungleCs: 0,
          cs: 150,
          result: 'WIN' as const,
        },
      ],
    );
    mockProvider(vi.fn().mockResolvedValue(combinedProfile), vi.fn(), 'riot', 100, queueFetcher);
    mocks.updateEventAfterPlayerRefresh.mockResolvedValue({
      newMatches: 1,
    });
    const result = await refreshPlayer(player);
    expect(result).toBe(true);
    expect(queueFetcher).toHaveBeenCalledTimes(2);
    expect(mocks.getLatestEventMatchCursor).toHaveBeenCalledWith(100, 'SOLORANKED');
    expect(mocks.getLatestEventMatchCursor).toHaveBeenCalledWith(100, 'FLEXRANKED');
    expect(mocks.updateEventAfterPlayerRefresh).toHaveBeenCalledTimes(2);
    const refreshCalls = mocks.updateEventAfterPlayerRefresh.mock.calls;
    expect(refreshCalls.map((call) => call[1])).toEqual(['SOLORANKED', 'FLEXRANKED']);
    expect(refreshCalls[0][4][0].id).toBe('solo-1');
    expect(refreshCalls[1][4][0].id).toBe('flex-1');
    expect(mocks.recordLpRankObservation).toHaveBeenCalledTimes(2);
  });
  it('does not track a queue without a valid start snapshot', async () => {
    mockActiveEventParticipant();
    mocks.getActiveEvent.mockResolvedValue({
      id: 10,
      name: 'Flex Event',
      game: 'lol',
      eventType: 'lp',
      source: 'auto',
      gameMode: 'ranked_flex',
      startsAt: '2026-09-01T18:00:00.000Z',
      endsAt: '2026-09-03T18:00:00.000Z',
      status: 'active',
    });
    mocks.getQueueRankSnapshot.mockResolvedValue({
      eventParticipantId: 100,
      queueType: 'FLEXRANKED',
      startRankScore: null,
      startCapturedAt: '2026-09-01T18:00:00.000Z',
    });
    mockProvider(vi.fn().mockResolvedValue(profile), vi.fn());
    const result = await refreshPlayer(player);
    expect(result).toBe(false);
    expect(mocks.updateEventAfterPlayerRefresh).not.toHaveBeenCalled();
    expect(mocks.getLatestEventMatchCursor).not.toHaveBeenCalled();
  });
});
