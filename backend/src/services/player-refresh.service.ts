import type { Player } from '../db/players';
import {
  markPlayerFetchAttempt,
  savePlayerCacheError,
  savePlayerCacheSuccess,
} from '../db/player-cache';
import { getActiveEvent, getEventParticipant, getLatestEventMatchCursor } from '../db/events';
import { updateEventAfterPlayerRefresh } from '../db/event-refresh';
import { calculateRankScore } from '../rank';
import { broadcastLeagueDataProviderHealth, getLeagueDataProvider } from './league-data.service';
import { fetchIncrementalRankedMatches } from './match-sync.service';
import {
  getLeaderboardPlayer,
  loadLeaderboardFromDatabase,
  refreshLeaderboardPlayer,
  setLeaderboardPlayerError,
} from './leaderboard.service';
import { withTimeout } from '../utils/with-timeout';
import {
  recordPlayerRefreshAttempt,
  recordPlayerRefreshDuration,
  recordPlayerRefreshFailure,
  recordPlayerRefreshSuccess,
  recordPlayerRefreshSuccessTimestamp,
} from '../runtime/monitoring-state';
import {
  recordLpProviderHistoryObservations,
  recordLpRankObservation,
} from '../db/lp-reconciliation';
import { savePlayerRankedQueue } from '../db/player-ranked-queues';
import {
  getLeagueEventQueues,
  isLeagueRankedQueue,
  type LeagueEventGameMode,
  type LeagueRankedQueue,
} from '../domain/league-queues';
import { getQueueRankSnapshot } from '../db/event-rank-snapshots';
import { log } from '../utils/logging';

interface RefreshPlayerOptions {
  updateLeaderboard?: boolean;
  requireCompleteMatchSync?: boolean;
}

const DEFAULT_PROVIDER_REQUEST_TIMEOUT_MS = 15_000;
const RIOT_PROFILE_REQUEST_TIMEOUT_MS = 60_000;
const RIOT_MATCH_REQUEST_TIMEOUT_MS = 120_000;

export async function refreshPlayer(
  player: Player,
  options: RefreshPlayerOptions = {},
): Promise<boolean> {
  const startedAt = Date.now();
  const updateLeaderboard = options.updateLeaderboard ?? true;
  const requireCompleteMatchSync = options.requireCompleteMatchSync ?? false;
  log('PLAYER REFRESH', 'info', `${player.gameName}#${player.tagLine}`);
  recordPlayerRefreshAttempt();
  try {
    await markPlayerFetchAttempt(player.id);
    const provider = await getLeagueDataProvider();
    const profileTimeoutMs =
      provider.name === 'riot'
        ? RIOT_PROFILE_REQUEST_TIMEOUT_MS
        : DEFAULT_PROVIDER_REQUEST_TIMEOUT_MS;
    const matchTimeoutMs =
      provider.name === 'riot'
        ? RIOT_MATCH_REQUEST_TIMEOUT_MS
        : DEFAULT_PROVIDER_REQUEST_TIMEOUT_MS;
    const profile = await withTimeout(
      provider.getSummonerProfile(player.gameName, player.tagLine, player.region),
      profileTimeoutMs,
      `Provider profile request timed out after ${profileTimeoutMs}ms`,
    );
    const rankObservedAt = new Date();
    const rankScores: Partial<Record<LeagueRankedQueue, number>> = {};
    for (const queue of profile.queues) {
      if (!isLeagueRankedQueue(queue.gameType)) {
        continue;
      }
      if (!queue.tier || queue.lp === null || queue.wins === null || queue.losses === null) {
        continue;
      }
      const queueRankScore = calculateRankScore(queue.tier, queue.division, queue.lp);
      if (queueRankScore === null) {
        continue;
      }
      rankScores[queue.gameType] = queueRankScore;
      await savePlayerRankedQueue({
        playerId: player.id,
        queueType: queue.gameType,
        tier: queue.tier,
        division: queue.division,
        lp: queue.lp,
        rankScore: queueRankScore,
        wins: queue.wins,
        losses: queue.losses,
      });
    }
    const solo = profile.queues.find((queue) => queue.gameType === 'SOLORANKED');
    const soloRankScore = rankScores.SOLORANKED ?? null;
    await savePlayerCacheSuccess({
      playerId: player.id,
      profileImageUrl: profile.profileImageUrl,
      tier: soloRankScore !== null ? (solo?.tier ?? null) : null,
      division: soloRankScore !== null ? (solo?.division ?? null) : null,
      lp: soloRankScore !== null ? (solo?.lp ?? null) : null,
      rankScore: soloRankScore,
      seasonWins: soloRankScore !== null ? (solo?.wins ?? null) : null,
      seasonLosses: soloRankScore !== null ? (solo?.losses ?? null) : null,
    });
    for (const queue of profile.queues) {
      if (!isLeagueRankedQueue(queue.gameType)) {
        continue;
      }
      if (!queue.tier || queue.lp === null || queue.wins === null || queue.losses === null) {
        continue;
      }
      const queueRankScore = calculateRankScore(queue.tier, queue.division, queue.lp);
      if (queueRankScore === null) {
        continue;
      }
    }
    let refreshedEventId: number | null = null;
    const event = await getActiveEvent();
    if (event && event.startsAt) {
      if (event.game !== 'lol') {
        throw new Error(`Unsupported event game: ${event.game}`);
      }
      const validModes: readonly string[] = ['ranked_solo', 'ranked_flex', 'ranked_combined'];
      if (!validModes.includes(event.gameMode)) {
        throw new Error(`Unsupported LoL game mode: ${event.gameMode}`);
      }
      const gameMode = event.gameMode as LeagueEventGameMode;
      const eventQueues = getLeagueEventQueues(gameMode);
      const participant = await getEventParticipant(event.id, player.id);
      if (participant) {
        if (!provider.getRecentMatchesForQueue) {
          throw new Error(
            `Provider ${provider.name} does not support queue-specific match fetching`,
          );
        }
        const activeQueues: LeagueRankedQueue[] = [];
        const snapshots: Partial<
          Record<LeagueRankedQueue, Awaited<ReturnType<typeof getQueueRankSnapshot>>>
        > = {};
        for (const queueType of eventQueues) {
          const snapshot = await getQueueRankSnapshot(participant.id, queueType);
          snapshots[queueType] = snapshot;
          if (snapshot?.startRankScore !== null && snapshot?.startRankScore !== undefined) {
            activeQueues.push(queueType);
          }
        }
        if (activeQueues.length === 0) {
          throw new Error(`No valid event rank snapshot for participant ${participant.id}`);
        }
        const cursors: Partial<
          Record<LeagueRankedQueue, Awaited<ReturnType<typeof getLatestEventMatchCursor>>>
        > = {};
        for (const queueType of activeQueues) {
          cursors[queueType] = await getLatestEventMatchCursor(participant.id, queueType);
        }
        const matchSync = await fetchIncrementalRankedMatches(
          activeQueues,
          (queueType, limit) =>
            withTimeout(
              provider.getRecentMatchesForQueue!(
                player.gameName,
                player.tagLine,
                player.region,
                queueType,
                limit,
              ),
              matchTimeoutMs,
              `Provider ${queueType} match request timed out after ${matchTimeoutMs}ms`,
            ),
          event.startsAt,
          cursors,
          provider.maxRecentMatches,
        );
        for (const queueType of activeQueues) {
          const queueSync = matchSync.byQueue[queueType];
          if (!queueSync) {
            throw new Error(`Missing match sync result for ${queueType}`);
          }
          if (queueSync.requestedLimit > 5) {
            log(
              'MATCH SYNC',
              'info',
              `${player.gameName}#${player.tagLine} (${queueType}): ` +
                `backfill expanded to ${queueSync.requestedLimit} matches`,
            );
          }
          if (!queueSync.anchorReached) {
            const message =
              `${queueType}: match backfill limit reached before sync anchor ` +
              `(${queueSync.requestedLimit} matches)`;

            if (requireCompleteMatchSync) {
              throw new Error(message);
            }
            log(
              'MATCH SYNC',
              'warn',
              `${player.gameName}#${player.tagLine}: ${message}; ` +
                'storing discovered matches as pending',
            );
          }
        }
        for (const queueType of activeQueues) {
          const queueSync = matchSync.byQueue[queueType]!;
          const snapshot = snapshots[queueType];
          if (!snapshot) {
            throw new Error(`Missing snapshot for ${queueType}`);
          }
          const matchResult = await updateEventAfterPlayerRefresh(
            participant.id,
            queueType,
            snapshot.startCapturedAt,
            event.endsAt,
            queueSync.matches,
            {
              advanceSyncAnchor: queueSync.anchorReached,
            },
          );
          if (queueType === 'SOLORANKED') {
            const historyStartsAt = new Date(snapshot.startCapturedAt).getTime();
            const historyEndsAt = event.endsAt ? new Date(event.endsAt).getTime() : null;
            const historyObservations = profile.lpHistory.flatMap((entry) => {
              const observedAt = new Date(entry.createdAt);
              const timestamp = observedAt.getTime();
              if (!Number.isFinite(timestamp)) {
                log(
                  'LP HISTORY',
                  'warn',
                  `Ignoring provider history with invalid timestamp: ${entry.createdAt}`,
                );
                return [];
              }
              if (
                timestamp < historyStartsAt ||
                (historyEndsAt !== null && timestamp > historyEndsAt) ||
                !entry.tier ||
                entry.lp === null
              ) {
                return [];
              }
              try {
                const score = calculateRankScore(entry.tier, entry.division, entry.lp);
                return score === null ? [] : [{ rankScore: score, observedAt }];
              } catch (error) {
                log('LP HISTORY', 'warn', `Invalid history entry: ${error}`);
                return [];
              }
            });
            await recordLpProviderHistoryObservations(participant.id, historyObservations);
          }
          const currentRankScore = rankScores[queueType];
          if (currentRankScore !== undefined) {
            await recordLpRankObservation(
              participant.id,
              queueType,
              currentRankScore,
              rankObservedAt,
              matchResult.newMatches > 0,
            );
          }
          if (matchResult.newMatches > 0) {
            log(
              'EVENT',
              'info',
              `${player.gameName}#${player.tagLine} (${queueType}): ` +
                `${matchResult.newMatches} new match(es)`,
            );
          }
        }
        refreshedEventId = event.id;
      }
    }
    if (updateLeaderboard) {
      if (refreshedEventId !== null) {
        await refreshLeaderboardPlayer(refreshedEventId, player.id);
      } else {
        await loadLeaderboardFromDatabase();
      }
    }
    const cached = updateLeaderboard ? getLeaderboardPlayer(player.id) : null;
    if (cached) {
      log(
        'PLAYER REFRESH',
        'info',
        `${player.gameName}#${player.tagLine}: ` +
          `${cached.current.tier} ` +
          `${cached.current.division ?? ''} ` +
          `${cached.current.lp} LP | ` +
          `${cached.lpGain >= 0 ? '+' : ''}` +
          `${cached.lpGain} LP | ` +
          `${cached.record.wins}W/${cached.record.losses}L ✓`,
      );
    } else {
      log('PLAYER REFRESH', 'info', `${player.gameName}#${player.tagLine} successfully updated`);
    }
    const completedAt = Date.now();
    recordPlayerRefreshDuration((completedAt - startedAt) / 1000);
    recordPlayerRefreshSuccessTimestamp(completedAt / 1000);
    recordPlayerRefreshSuccess();
    return true;
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    recordPlayerRefreshDuration((Date.now() - startedAt) / 1000);
    recordPlayerRefreshFailure();
    log('PLAYER REFRESH', 'error', `${player.gameName}#${player.tagLine} failed: ${message}`);
    await savePlayerCacheError(player.id, message).catch((dbError) => {
      log('DB', 'error', `Could not persist player refresh error: ${dbError}`);
    });
    setLeaderboardPlayerError(player.id, message);
    return false;
  } finally {
    broadcastLeagueDataProviderHealth();
  }
}
export async function refreshPlayersForSnapshot(players: Player[]): Promise<Player[]> {
  const failedPlayers: Player[] = [];
  for (const player of players) {
    const refreshed = await refreshPlayer(player, {
      updateLeaderboard: false,
      requireCompleteMatchSync: true,
    });
    if (!refreshed) {
      failedPlayers.push(player);
    }
  }
  return failedPlayers;
}
