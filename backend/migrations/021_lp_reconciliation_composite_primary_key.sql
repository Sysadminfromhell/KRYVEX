ALTER TABLE lp_reconciliation_queue
DROP CONSTRAINT lp_reconciliation_queue_pkey;

ALTER TABLE lp_reconciliation_queue
ADD CONSTRAINT lp_reconciliation_queue_pkey
PRIMARY KEY (event_participant_id, queue_type);

-- The composite primary key already provides this index.
DROP INDEX lp_reconciliation_queue_participant_queue_idx;
