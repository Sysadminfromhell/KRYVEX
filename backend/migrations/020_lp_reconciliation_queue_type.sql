ALTER TABLE lp_reconciliation_queue
ADD COLUMN queue_type TEXT NOT NULL DEFAULT 'SOLORANKED';

ALTER TABLE lp_reconciliation_queue
ADD CONSTRAINT lp_reconciliation_queue_type_check
CHECK (
    queue_type IN (
        'SOLORANKED',
        'FLEXRANKED'
    )
);

CREATE INDEX lp_reconciliation_queue_participant_queue_idx
ON lp_reconciliation_queue (
    event_participant_id,
    queue_type
);

DROP INDEX lp_rank_observations_unique_idx;

CREATE UNIQUE INDEX lp_rank_observations_unique_idx
ON lp_rank_observations (
    event_participant_id,
    queue_type,
    observed_at,
    rank_score,
    source
);
