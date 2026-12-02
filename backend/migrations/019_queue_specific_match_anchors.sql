DROP INDEX event_matches_sync_anchor_idx;

CREATE UNIQUE INDEX event_matches_sync_anchor_idx
ON event_matches (
    event_participant_id,
    queue_type
)
WHERE is_sync_anchor = TRUE;
