import { beforeEach, describe, expect, it, vi } from 'vitest';
import {
  captureQueueStartSnapshot,
  getQueueRankSnapshot,
  captureQueueEndSnapshot,
} from '../src/db/event-rank-snapshots';

const mocks = vi.hoisted(() => ({
  query: vi.fn(),
}));
vi.mock('../src/db/client', () => ({
  db: {
    query: mocks.query,
  },
}));

describe('event queue rank snapshots', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });
  it('captures a Flex start snapshot', async () => {
    mocks.query.mockResolvedValueOnce({
      rowCount: 1,
    });
    const captured = await captureQueueStartSnapshot({
      eventParticipantId: 42,
      queueType: 'FLEXRANKED',
      tier: 'GOLD',
      division: 2,
      lp: 75,
      rankScore: 1475,
      capturedAt: new Date('2026-12-02T14:00:00Z'),
    });
    expect(captured).toBe(true);
    const [sql, params] = mocks.query.mock.calls[0];
    expect(sql).toContain('ON CONFLICT');
    expect(sql).toContain('DO NOTHING');
    expect(params[1]).toBe('FLEXRANKED');
    expect(params[5]).toBe(1475);
  });
  it('never overwrites an existing start snapshot', async () => {
    mocks.query.mockResolvedValueOnce({
      rowCount: 0,
    });
    const captured = await captureQueueStartSnapshot({
      eventParticipantId: 42,
      queueType: 'SOLORANKED',
      tier: 'GOLD',
      division: 1,
      lp: 50,
      rankScore: 1550,
      capturedAt: new Date(),
    });
    expect(captured).toBe(false);
  });
  it('supports unranked players without inventing LP', async () => {
    mocks.query.mockResolvedValueOnce({
      rowCount: 1,
    });
    await captureQueueStartSnapshot({
      eventParticipantId: 42,
      queueType: 'FLEXRANKED',
      tier: null,
      division: null,
      lp: null,
      rankScore: null,
      capturedAt: new Date(),
    });
    const [, params] = mocks.query.mock.calls[0];
    expect(params.slice(2, 6)).toEqual([null, null, null, null]);
  });
  it('reads the selected queue snapshot', async () => {
    mocks.query.mockResolvedValueOnce({
      rows: [
        {
          event_participant_id: '42',
          queue_type: 'FLEXRANKED',
          start_rank_score: 1400,
          end_rank_score: null,
          last_resolved_rank_score: 1450,
          start_captured_at: new Date('2026-12-02T14:00:00Z'),
          end_captured_at: null,
        },
      ],
    });
    const snapshot = await getQueueRankSnapshot(42, 'FLEXRANKED');
    expect(snapshot?.startRankScore).toBe(1400);
    expect(snapshot?.lastResolvedRankScore).toBe(1450);
    expect(snapshot?.endRankScore).toBeNull();
    expect(mocks.query.mock.calls[0][1]).toEqual([42, 'FLEXRANKED']);
  });
  it('captures a Flex end snapshot', async () => {
    mocks.query.mockResolvedValueOnce({
      rowCount: 1,
    });
    const captured = await captureQueueEndSnapshot({
      eventParticipantId: 42,
      queueType: 'FLEXRANKED',
      tier: 'PLATINUM',
      division: 4,
      lp: 20,
      rankScore: 1620,
      capturedAt: new Date('2026-12-02T18:00:00Z'),
    });
    expect(captured).toBe(true);
    const [sql, params] = mocks.query.mock.calls[0];
    expect(sql).toContain('end_captured_at IS NULL');
    expect(sql).toContain('end_rank_score = $6');
    expect(params).toEqual([
      42,
      'FLEXRANKED',
      'PLATINUM',
      4,
      20,
      1620,
      new Date('2026-12-02T18:00:00Z'),
    ]);
  });
  it('does not overwrite an existing end snapshot', async () => {
    mocks.query.mockResolvedValueOnce({
      rowCount: 0,
    });
    const captured = await captureQueueEndSnapshot({
      eventParticipantId: 42,
      queueType: 'SOLORANKED',
      tier: 'GOLD',
      division: 1,
      lp: 70,
      rankScore: 1570,
      capturedAt: new Date(),
    });
    expect(captured).toBe(false);
  });
});
