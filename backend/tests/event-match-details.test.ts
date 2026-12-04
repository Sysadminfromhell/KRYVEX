import type { PoolClient } from 'pg';
import { describe, expect, it, vi } from 'vitest';
import {
  getEventMatchDetails,
  replaceEventMatchDetails,
  syncRecentEventMatchDetails,
} from '../src/db/event-match-details';
import type { SummonerMatch } from '../src/providers/league-data.types';

function createMatch(): SummonerMatch {
  return {
    id: 'match-123',
    createdAt: '2026-09-09T18:00:00.000Z',
    gameType: 'SOLORANKED',
    durationSeconds: 1852,
    championId: 90,
    champion: 'Malzahar',
    position: 'MID',
    items: ['3118', '6653'],
    damageToChampions: 23335,
    kills: 4,
    deaths: 0,
    assists: 10,
    laneCs: 244,
    jungleCs: 0,
    cs: 244,
    result: 'WIN',
    participants: [
      {
        side: 'ALLY',
        position: 'MID',
        championId: 90,
        champion: 'Malzahar',
        items: ['3118', '6653'],
        damageToChampions: 23335,
        kills: 4,
        deaths: 0,
        assists: 10,
        laneCs: 244,
        jungleCs: 0,
        cs: 244,
        isTrackedPlayer: true,
      },
      {
        side: 'ENEMY',
        position: 'MID',
        championId: 112,
        champion: 'Viktor',
        items: ['2503', '3113'],
        damageToChampions: 11708,
        kills: 1,
        deaths: 8,
        assists: 2,
        laneCs: 140,
        jungleCs: 3,
        cs: 143,
        isTrackedPlayer: false,
      },
    ],
  };
}

describe('event match details', () => {
  it('skips detail synchronization when matches have no participants', async () => {
    const match = createMatch();
    match.participants = undefined;
    const query = vi.fn();
    const client = {
      query,
    } as unknown as Pick<PoolClient, 'query'>;
    await syncRecentEventMatchDetails(client, 100, 'SOLORANKED', [match]);
    expect(query).not.toHaveBeenCalled();
  });
  it('ignores matches from other ranked queues', async () => {
    const soloMatch = createMatch();
    soloMatch.id = 'solo-1';
    const flexMatch = createMatch();
    flexMatch.id = 'flex-1';
    flexMatch.gameType = 'FLEXRANKED';
    const query = vi.fn().mockImplementation(async (sql: string) => {
      if (sql.includes('SELECT id') && sql.includes('FROM event_matches')) {
        return {
          rows: [{ id: '502' }],
          rowCount: 1,
        };
      }
      return {
        rows: [],
        rowCount: 1,
      };
    });
    const client = {
      query,
    } as unknown as Pick<PoolClient, 'query'>;
    await syncRecentEventMatchDetails(client, 100, 'FLEXRANKED', [soloMatch, flexMatch]);
    const matchLookups = query.mock.calls.filter(([sql]) =>
      String(sql).includes('FROM event_matches'),
    );
    expect(matchLookups).toHaveLength(1);
    expect(matchLookups[0][1]).toEqual([100, 'flex-1', 'FLEXRANKED']);
  });
  it('synchronizes rich details for Flex matches', async () => {
    const match = createMatch();
    match.gameType = 'FLEXRANKED';
    const query = vi.fn().mockImplementation(async (sql: string) => {
      if (sql.includes('SELECT id') && sql.includes('FROM event_matches')) {
        return {
          rows: [{ id: '501' }],
          rowCount: 1,
        };
      }
      return {
        rows: [],
        rowCount: 1,
      };
    });
    const client = {
      query,
    } as unknown as Pick<PoolClient, 'query'>;
    await syncRecentEventMatchDetails(client, 100, 'FLEXRANKED', [match]);
    const matchLookup = query.mock.calls.find(([sql]) =>
      String(sql).includes('FROM event_matches'),
    );
    expect(matchLookup).toBeDefined();
    expect(String(matchLookup?.[0])).toContain('queue_type = $3');
    expect(matchLookup?.[1]).toEqual([100, 'match-123', 'FLEXRANKED']);
    expect(
      query.mock.calls.some(([sql]) => String(sql).includes('INSERT INTO event_match_details')),
    ).toBe(true);
    expect(
      query.mock.calls.some(([sql]) =>
        String(sql).includes('INSERT INTO event_match_participants'),
      ),
    ).toBe(true);
    expect(query).toHaveBeenCalledWith('COMMIT');
  });
  it('replaces rich match details and participants', async () => {
    const query = vi.fn().mockResolvedValue({
      rows: [],
      rowCount: 1,
    });
    const client = {
      query,
    } as unknown as Pick<PoolClient, 'query'>;
    const match = createMatch();
    match.championId = 1;
    match.champion = 'Annie';
    match.position = 'TOP';
    match.kills = 1;
    match.deaths = 6;
    match.assists = 3;
    match.cs = 120;
    await replaceEventMatchDetails(client, 501, match);
    expect(query).toHaveBeenCalledTimes(4);
    const detailCall = query.mock.calls[0];
    expect(String(detailCall[0])).toContain('INSERT INTO event_match_details');
    expect(detailCall[1]).toEqual([501, 1852]);
    const deleteCall = query.mock.calls[1];
    expect(String(deleteCall[0])).toContain('DELETE FROM event_match_participants');
    expect(deleteCall[1]).toEqual([501]);
    const participantsCall = query.mock.calls[2];
    expect(String(participantsCall[0])).toContain('INSERT INTO event_match_participants');
    expect(participantsCall[1]).toEqual([
      501,
      'ALLY',
      'MID',
      90,
      'Malzahar',
      4,
      0,
      10,
      244,
      0,
      244,
      23335,
      ['3118', '6653'],
      true,
      'ENEMY',
      'MID',
      112,
      'Viktor',
      1,
      8,
      2,
      140,
      3,
      143,
      11708,
      ['2503', '3113'],
      false,
    ]);
    const summaryCall = query.mock.calls[3];
    expect(String(summaryCall[0])).toContain('UPDATE event_matches');
    expect(summaryCall[1]).toEqual([501, 90, 'Malzahar', 'MID', 4, 0, 10, 244]);
  });
  it('rejects match details without exactly one tracked player', async () => {
    const query = vi.fn();
    const client = {
      query,
    } as unknown as Pick<PoolClient, 'query'>;
    const match = createMatch();
    match.participants = match.participants?.map((participant) => ({
      ...participant,
      isTrackedPlayer: false,
    }));
    await expect(replaceEventMatchDetails(client, 501, match)).rejects.toThrow(
      'must contain exactly one tracked player',
    );
    expect(query).not.toHaveBeenCalled();
  });
  it('loads rich details for a specific event player match', async () => {
    const query = vi
      .fn()
      .mockResolvedValueOnce({
        rows: [
          {
            event_match_id: '501',
            duration_seconds: 1852,
          },
        ],
        rowCount: 1,
      })
      .mockResolvedValueOnce({
        rows: [
          {
            side: 'ALLY',
            position: 'MID',
            champion_id: 90,
            champion: 'Malzahar',
            kills: 4,
            deaths: 0,
            assists: 10,
            lane_cs: 244,
            jungle_cs: 0,
            cs: 244,
            damage_to_champions: 23335,
            items: ['3118', '6653', '3175'],
            is_tracked_player: true,
          },
          {
            side: 'ENEMY',
            position: 'MID',
            champion_id: 112,
            champion: 'Viktor',
            kills: 1,
            deaths: 8,
            assists: 2,
            lane_cs: 140,
            jungle_cs: 3,
            cs: 143,
            damage_to_champions: 11708,
            items: ['2503', '3113', '3175'],
            is_tracked_player: false,
          },
        ],
        rowCount: 2,
      });
    const client = {
      query,
    } as unknown as Pick<PoolClient, 'query'>;
    const details = await getEventMatchDetails(client, 42, 7, 'match-123');
    expect(query).toHaveBeenCalledTimes(2);
    expect(query.mock.calls[0][1]).toEqual([42, 7, 'match-123']);
    expect(query.mock.calls[1][1]).toEqual(['501']);
    expect(details).toEqual({
      durationSeconds: 1852,
      participants: [
        {
          side: 'ALLY',
          position: 'MID',
          championId: 90,
          champion: 'Malzahar',
          kills: 4,
          deaths: 0,
          assists: 10,
          laneCs: 244,
          jungleCs: 0,
          cs: 244,
          damageToChampions: 23335,
          items: ['3118', '6653', '3175'],
          isTrackedPlayer: true,
        },
        {
          side: 'ENEMY',
          position: 'MID',
          championId: 112,
          champion: 'Viktor',
          kills: 1,
          deaths: 8,
          assists: 2,
          laneCs: 140,
          jungleCs: 3,
          cs: 143,
          damageToChampions: 11708,
          items: ['2503', '3113', '3175'],
          isTrackedPlayer: false,
        },
      ],
    });
  });
  it('returns null when rich match details do not exist', async () => {
    const query = vi.fn().mockResolvedValue({
      rows: [],
      rowCount: 0,
    });
    const client = {
      query,
    } as unknown as Pick<PoolClient, 'query'>;
    const details = await getEventMatchDetails(client, 42, 7, 'missing-match');
    expect(details).toBeNull();
    expect(query).toHaveBeenCalledTimes(1);
  });
});
