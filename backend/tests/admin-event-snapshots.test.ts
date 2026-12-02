import { beforeEach, describe, expect, it, vi } from 'vitest';
import { endAdminEvent } from '../src/db/admin-events';

const mocks = vi.hoisted(() => ({
  connect: vi.fn(),
  query: vi.fn(),
  poolQuery: vi.fn(),
  release: vi.fn(),
}));
vi.mock('../src/db/client', () => ({
  db: {
    connect: mocks.connect,
    query: mocks.poolQuery,
  },
}));

const eventId = 42;
beforeEach(() => {
  vi.clearAllMocks();
  mocks.connect.mockResolvedValue({
    query: mocks.query,
    release: mocks.release,
  });
  mocks.query.mockImplementation(async (sql: string) => {
    const statement = sql.replace(/\s+/g, ' ').trim();
    if (statement === 'BEGIN' || statement === 'COMMIT') {
      return { rows: [], rowCount: null };
    }
    if (statement === 'ROLLBACK') {
      return { rows: [], rowCount: null };
    }
    if (statement.includes("AND status = 'active'")) {
      return {
        rows: [{ id: String(eventId) }],
        rowCount: 1,
      };
    }
    if (statement.includes('participant_count')) {
      return {
        rows: [{ participant_count: '3' }],
        rowCount: 1,
      };
    }
    if (statement.includes('UPDATE event_participants ep')) {
      return { rows: [], rowCount: 3 };
    }
    if (statement.includes('AS snapshot_count')) {
      return {
        rows: [{ snapshot_count: '6' }],
        rowCount: 1,
      };
    }
    if (statement.includes('UPDATE event_participant_rank_snapshots ers')) {
      return { rows: [], rowCount: 6 };
    }
    if (statement.includes('UPDATE events')) {
      return { rows: [], rowCount: 1 };
    }
    if (statement.includes('AS missing_count')) {
      return {
        rows: [{ missing_count: '0' }],
        rowCount: 1,
      };
    }
    throw new Error(`Unexpected SQL: ${statement}`);
  });
  mocks.poolQuery.mockResolvedValue({
    rows: [
      {
        id: String(eventId),
        name: 'Test League',
        game: 'lol',
        event_type: 'league',
        source: 'auto',
        game_mode: 'ranked_solo',
        status: 'ended',
        starts_at: new Date('2026-12-01T10:00:00Z'),
        ends_at: new Date('2026-12-02T10:00:00Z'),
        created_at: new Date('2026-11-30T10:00:00Z'),
        updated_at: new Date('2026-12-02T10:00:00Z'),
        participant_count: '3',
      },
    ],
  });
});

describe('event queue snapshot completion', () => {
  it('commits all queue end snapshots atomically', async () => {
    const result = await endAdminEvent(eventId);
    expect(result.status).toBe('ended');
    const statements = mocks.query.mock.calls.map(([sql]) => String(sql));
    const snapshotIndex = statements.findIndex((sql) =>
      sql.includes('UPDATE event_participant_rank_snapshots ers'),
    );
    const eventUpdateIndex = statements.findIndex((sql) => sql.includes('UPDATE events'));
    expect(snapshotIndex).toBeGreaterThan(-1);
    expect(eventUpdateIndex).toBeGreaterThan(snapshotIndex);
    expect(mocks.query).toHaveBeenCalledWith('COMMIT');
    expect(mocks.query).not.toHaveBeenCalledWith('ROLLBACK');
    expect(mocks.release).toHaveBeenCalledOnce();
  });
  it('rolls back if queue end snapshots are incomplete', async () => {
    const originalImplementation = mocks.query.getMockImplementation();
    if (!originalImplementation) {
      throw new Error('Missing SQL mock implementation');
    }
    mocks.query.mockImplementation(async (...args) => {
      const sql = String(args[0]);
      if (sql.includes('UPDATE event_participant_rank_snapshots ers')) {
        return {
          rows: [],
          rowCount: 5,
        };
      }
      return originalImplementation(...args);
    });
    await expect(endAdminEvent(eventId)).rejects.toThrow('EVENT_QUEUE_END_SNAPSHOT_INCOMPLETE');
    expect(mocks.query).toHaveBeenCalledWith('ROLLBACK');
    expect(mocks.query).not.toHaveBeenCalledWith('COMMIT');
    expect(mocks.release).toHaveBeenCalledOnce();
  });
  it('rejects events with missing required queue snapshots', async () => {
    const originalImplementation = mocks.query.getMockImplementation();
    if (!originalImplementation) {
      throw new Error('Missing SQL mock implementation');
    }
    mocks.query.mockImplementation(async (...args) => {
      const sql = String(args[0]);
      if (sql.includes('AS missing_count')) {
        return {
          rows: [{ missing_count: '1' }],
          rowCount: 1,
        };
      }
      return originalImplementation(...args);
    });
    await expect(endAdminEvent(eventId)).rejects.toThrow('EVENT_REQUIRED_QUEUE_SNAPSHOT_MISSING');
    expect(mocks.query).toHaveBeenCalledWith('ROLLBACK');
    expect(mocks.query).not.toHaveBeenCalledWith('COMMIT');
    expect(mocks.release).toHaveBeenCalledOnce();
  });
});
