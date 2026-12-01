
-- KRYVEX v2.6.0
-- Prepare events for multi-game support and configurable scoring.

ALTER TABLE events
    ADD COLUMN game TEXT NOT NULL DEFAULT 'lol',
    ADD COLUMN event_type TEXT NOT NULL DEFAULT 'lp',
    ADD COLUMN source TEXT NOT NULL DEFAULT 'auto',
    ADD COLUMN game_mode TEXT NOT NULL DEFAULT 'ranked_solo';

ALTER TABLE events
    ADD CONSTRAINT events_event_type_check
        CHECK (event_type IN ('lp', 'league'));

ALTER TABLE events
    ADD CONSTRAINT events_game_check
        CHECK (game ~ '^[a-z][a-z0-9_]*$'),
    ADD CONSTRAINT events_source_check
        CHECK (source ~ '^[a-z][a-z0-9_]*$'),
    ADD CONSTRAINT events_game_mode_check
        CHECK (game_mode ~ '^[a-z][a-z0-9_]*$');
