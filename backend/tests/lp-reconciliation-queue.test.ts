import { beforeEach, describe, expect, it, vi } from 'vitest';
import { claimLpReconciliationJobs } from '../src/db/lp-reconciliation';

const mocks = vi.hoisted(() => ({
  query: vi.fn(),
}));
vi.mock('../src/db/client', () => ({
  db: {
    query: mocks.query,
  },
}));

describe('LP reconciliation queue identity', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });
  it('returns the ranked queue of a claimed job', async () => {
    mocks.query.mockResolvedValueOnce({
      rows: [
        {
          event_participant_id: '42',
          queue_type: 'SOLORANKED',
          attempt_count: 2,
          next_attempt_at: new Date('2026-12-02T12:00:00Z'),
          last_attempt_at: new Date('2026-12-02T11:00:00Z'),
          last_error: null,
          locked_until: new Date('2026-12-02T12:02:00Z'),
          created_at: new Date('2026-12-01T10:00:00Z'),
          updated_at: new Date('2026-12-02T12:00:00Z'),
        },
      ],
      rowCount: 1,
    });
    const jobs = await claimLpReconciliationJobs(1, 120);
    expect(jobs).toHaveLength(1);
    expect(jobs[0]).toMatchObject({
      eventParticipantId: 42,
      queueType: 'SOLORANKED',
      attemptCount: 2,
    });
    const [sql, params] = mocks.query.mock.calls[0];
    expect(String(sql)).toContain('queue.queue_type');
    expect(params).toEqual([1, 120]);
  });
  it('returns no jobs when the queue is empty', async () => {
    mocks.query.mockResolvedValueOnce({
      rows: [],
      rowCount: 0,
    });
    const jobs = await claimLpReconciliationJobs();
    expect(jobs).toEqual([]);
  });
  it('claims jobs using participant and queue identity', async () => {
    mocks.query.mockResolvedValueOnce({
      rows: [],
      rowCount: 0,
    });
    await claimLpReconciliationJobs(5, 120);
    const [sql, params] = mocks.query.mock.calls[0];
    const statement = String(sql).replace(/\s+/g, ' ');
    expect(statement).toContain('queue.event_participant_id = due_jobs.event_participant_id');
    expect(statement).toContain('queue.queue_type = due_jobs.queue_type');
    expect(statement).toContain('FOR UPDATE SKIP LOCKED');
    expect(params).toEqual([5, 120]);
  });
  it('claims both ranked queues without a Solo-only filter', async () => {
    mocks.query.mockResolvedValueOnce({
      rows: [],
      rowCount: 0,
    });
    await claimLpReconciliationJobs();
    const [sql] = mocks.query.mock.calls[0];
    const statement = String(sql);
    expect(statement).not.toContain("queue_type = 'SOLORANKED'");
    expect(statement).toContain('queue.queue_type = due_jobs.queue_type');
    expect(statement).toContain('FOR UPDATE SKIP LOCKED');
  });
  it('returns separate jobs for Solo and Flex', async () => {
    const baseJob = {
      event_participant_id: '42',
      attempt_count: 2,
      next_attempt_at: new Date('2026-12-04T12:00:00Z'),
      last_attempt_at: null,
      last_error: null,
      locked_until: new Date('2026-12-04T12:02:00Z'),
      created_at: new Date('2026-12-04T11:00:00Z'),
      updated_at: new Date('2026-12-04T12:00:00Z'),
    };
    mocks.query.mockResolvedValueOnce({
      rows: [
        { ...baseJob, queue_type: 'SOLORANKED' },
        { ...baseJob, queue_type: 'FLEXRANKED' },
      ],
      rowCount: 2,
    });
    const jobs = await claimLpReconciliationJobs(2);
    expect(jobs).toHaveLength(2);
    expect(jobs.map((job) => job.queueType)).toEqual(['SOLORANKED', 'FLEXRANKED']);
    expect(jobs.every((job) => job.eventParticipantId === 42)).toBe(true);
  });
});
