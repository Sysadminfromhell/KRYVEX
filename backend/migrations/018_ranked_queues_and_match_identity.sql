ALTER TABLE players
ADD COLUMN riot_puuid TEXT NULL;

CREATE UNIQUE INDEX players_riot_puuid_unique_idx
ON players (riot_puuid)
WHERE riot_puuid IS NOT NULL;

CREATE TABLE player_ranked_queues (
    player_id BIGINT NOT NULL
        REFERENCES players(id) ON DELETE CASCADE,

    queue_type TEXT NOT NULL,

    tier TEXT NULL,
    division SMALLINT NULL,
    lp INTEGER NULL,
    rank_score INTEGER NULL,

    season_wins INTEGER NULL,
    season_losses INTEGER NULL,

    last_successful_fetch_at TIMESTAMPTZ NULL,

    PRIMARY KEY (player_id, queue_type),

    CONSTRAINT player_ranked_queues_type_check
        CHECK (queue_type IN ('SOLORANKED', 'FLEXRANKED')),

    CONSTRAINT player_ranked_queues_division_check
        CHECK (division IS NULL OR division BETWEEN 1 AND 4),

    CONSTRAINT player_ranked_queues_lp_check
        CHECK (lp IS NULL OR lp >= 0),

    CONSTRAINT player_ranked_queues_score_check
        CHECK (rank_score IS NULL OR rank_score >= 0),

    CONSTRAINT player_ranked_queues_wins_check
        CHECK (season_wins IS NULL OR season_wins >= 0),

    CONSTRAINT player_ranked_queues_losses_check
        CHECK (season_losses IS NULL OR season_losses >= 0)
);

INSERT INTO player_ranked_queues (
    player_id,
    queue_type,
    tier,
    division,
    lp,
    rank_score,
    season_wins,
    season_losses,
    last_successful_fetch_at
)
SELECT
    player_id,
    'SOLORANKED',
    tier,
    division,
    lp,
    rank_score,
    season_wins,
    season_losses,
    last_successful_fetch_at
FROM player_cache;

CREATE TABLE event_participant_rank_snapshots (
    event_participant_id BIGINT NOT NULL
        REFERENCES event_participants(id) ON DELETE CASCADE,

    queue_type TEXT NOT NULL,

    start_tier TEXT NULL,
    start_division SMALLINT NULL,
    start_lp INTEGER NULL,
    start_rank_score INTEGER NULL,

    end_tier TEXT NULL,
    end_division SMALLINT NULL,
    end_lp INTEGER NULL,
    end_rank_score INTEGER NULL,

    last_resolved_rank_score INTEGER NULL,

    start_captured_at TIMESTAMPTZ NOT NULL,
    end_captured_at TIMESTAMPTZ NULL,

    PRIMARY KEY (event_participant_id, queue_type),

    CONSTRAINT event_rank_snapshots_queue_check
        CHECK (queue_type IN ('SOLORANKED', 'FLEXRANKED')),

    CONSTRAINT event_rank_snapshots_division_check
        CHECK (
            (start_division IS NULL OR start_division BETWEEN 1 AND 4)
            AND
            (end_division IS NULL OR end_division BETWEEN 1 AND 4)
        ),

    CONSTRAINT event_rank_snapshots_lp_check
        CHECK (
            (start_lp IS NULL OR start_lp >= 0)
            AND
            (end_lp IS NULL OR end_lp >= 0)
        ),

    CONSTRAINT event_rank_snapshots_score_check
        CHECK (
            (start_rank_score IS NULL OR start_rank_score >= 0)
            AND
            (end_rank_score IS NULL OR end_rank_score >= 0)
            AND
            (last_resolved_rank_score IS NULL OR last_resolved_rank_score >= 0)
        )
);

INSERT INTO event_participant_rank_snapshots (
    event_participant_id,
    queue_type,
    start_tier,
    start_division,
    start_lp,
    start_rank_score,
    end_tier,
    end_division,
    end_lp,
    end_rank_score,
    last_resolved_rank_score,
    start_captured_at,
    end_captured_at
)
SELECT
    id,
    'SOLORANKED',
    start_tier,
    start_division,
    start_lp,
    start_rank_score,
    end_tier,
    end_division,
    end_lp,
    end_rank_score,
    last_resolved_rank_score,
    snapshot_captured_at,
    ended_snapshot_at
FROM event_participants;

ALTER TABLE event_matches
ADD COLUMN queue_type TEXT NOT NULL DEFAULT 'SOLORANKED';

ALTER TABLE event_matches
ADD CONSTRAINT event_matches_queue_type_check
CHECK (queue_type IN ('SOLORANKED', 'FLEXRANKED'));

CREATE INDEX event_matches_participant_queue_created_idx
ON event_matches (
    event_participant_id,
    queue_type,
    game_created_at DESC
);

ALTER TABLE lp_rank_observations
ADD COLUMN queue_type TEXT NOT NULL DEFAULT 'SOLORANKED';

ALTER TABLE lp_rank_observations
ADD CONSTRAINT lp_rank_observations_queue_type_check
CHECK (queue_type IN ('SOLORANKED', 'FLEXRANKED'));

CREATE INDEX lp_rank_observations_participant_queue_idx
ON lp_rank_observations (
    event_participant_id,
    queue_type,
    observed_at,
    id
);

ALTER TABLE event_match_participants
ADD COLUMN riot_puuid TEXT NULL;

CREATE INDEX event_match_participants_puuid_idx
ON event_match_participants (riot_puuid)
WHERE riot_puuid IS NOT NULL;
