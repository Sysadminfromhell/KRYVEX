
-- Queue-specific rank snapshots are now the authoritative
-- source for event ranking data.
--
-- Legacy participant rank fields must allow players
-- who are unranked in Solo/Duo but ranked in Flex.

ALTER TABLE event_participants
  ALTER COLUMN start_tier DROP NOT NULL,
  ALTER COLUMN start_lp DROP NOT NULL,
  ALTER COLUMN start_rank_score DROP NOT NULL,
  ALTER COLUMN start_wins DROP NOT NULL,
  ALTER COLUMN start_losses DROP NOT NULL,
  ALTER COLUMN last_resolved_rank_score DROP NOT NULL;
