import {
  applyLpReconciliationResolutions,
  completeClaimedLpReconciliation,
  getLpReconciliationContext,
  retryClaimedLpReconciliation,
} from '../db/lp-reconciliation';
import { resolveLpObservationDeltas } from './lp-observation-resolver';
import type { LeagueRankedQueue } from '../domain/league-queues';

export interface LpReconciliationRunResult {
  status: 'resolved' | 'retry' | 'complete';
  resolvedMatches: number;
  message: string;
  details?: string;
}
export function getLpReconciliationRetryDelaySeconds(attemptCount: number): number {
  if (attemptCount <= 1) return 120;
  if (attemptCount === 2) return 300;
  if (attemptCount === 3) return 900;
  if (attemptCount === 4) return 1800;
  return 3600;
}
export async function reconcileLpParticipant(
  eventParticipantId: number,
  attemptCount: number,
  queueType: LeagueRankedQueue,
): Promise<LpReconciliationRunResult> {
  let resolutionDiagnostic: string | undefined;
  const retry = async (
    message: string,
    delaySeconds = getLpReconciliationRetryDelaySeconds(attemptCount),
  ): Promise<LpReconciliationRunResult> => {
    await retryClaimedLpReconciliation(
      eventParticipantId,
      attemptCount,
      delaySeconds,
      message,
      queueType,
    );
    return {
      status: 'retry',
      resolvedMatches: 0,
      message,
    };
  };
  try {
    const context = await getLpReconciliationContext(eventParticipantId, queueType);
    if (!context || context.unresolvedMatches.length === 0) {
      const completed = await completeClaimedLpReconciliation(
        eventParticipantId,
        attemptCount,
        queueType,
      );
      if (!completed) {
        return {
          status: 'retry',
          resolvedMatches: 0,
          message: 'LP reconciliation claim could not be completed',
        };
      }
      return {
        status: 'complete',
        resolvedMatches: 0,
        message: 'No unresolved matches',
      };
    }
    if (context.eventStatus !== 'active' && context.eventStatus !== 'ended') {
      return retry(`Event is ${context.eventStatus}`);
    }
    if (!context.unresolvedBlockSynchronized) {
      return retry('Unresolved block is not fully synchronized');
    }
    const resolutions = resolveLpObservationDeltas(
      context.leftRankScore,
      context.unresolvedMatches.map((match) => ({
        id: match.providerMatchId,
        createdAt: match.gameCreatedAt,
        durationSeconds: match.durationSeconds,
        result: match.result,
      })),
      context.rankObservations.map((observation) => ({
        id: observation.id,
        rankScore: observation.rankScore,
        observedAt: observation.observedAt,
        source: observation.source,
      })),
      {
        rightRankScore: context.rightRankScore,
        rightBoundaryAt: context.rightBoundaryAt,
        onDiagnostic: (message) => {
          resolutionDiagnostic ??= message;
        },
      },
    );
    if (resolutions.length === 0) {
      const result = await retry(`Resolved 0/${context.unresolvedMatches.length} matches`);
      return {
        ...result,
        ...(resolutionDiagnostic ? { details: resolutionDiagnostic } : {}),
      };
    }
    const result = await applyLpReconciliationResolutions({
      eventParticipantId,
      queueType,
      attemptCount,
      expectedLeftRankScore: context.leftRankScore,
      expectedRightRankScore: context.rightRankScore,
      expectedRightBoundaryAt: context.rightBoundaryAt,
      resolutions: resolutions.map((resolution) => ({
        providerMatchId: resolution.matchId,
        lpDelta: resolution.lpDelta,
        rankScoreAfter: resolution.rankScoreAfter,
        ...(resolution.observationId !== undefined
          ? { observationId: resolution.observationId }
          : {}),
        ...(resolution.isRemake === true ? { isRemake: true } : {}),
        ...(resolution.isProtectedZeroLpLoss === true ? { isProtectedZeroLpLoss: true } : {}),
      })),
    });
    if (!result.applied) {
      if (!result.remainingUnresolved) {
        await completeClaimedLpReconciliation(eventParticipantId, attemptCount, queueType);
        return {
          status: 'complete',
          resolvedMatches: 0,
          message: result.reason ?? 'Already resolved',
        };
      }
      return retry(result.reason ?? 'Could not apply LP reconciliation');
    }
    if (result.remainingUnresolved) {
      await retryClaimedLpReconciliation(eventParticipantId, attemptCount, 30, null, queueType);
      return {
        status: 'resolved',
        resolvedMatches: result.resolvedMatches,
        message:
          `Resolved ${result.resolvedMatches} match(es), ` + `more unresolved matches remain`,
      };
    }
    const completed = await completeClaimedLpReconciliation(
      eventParticipantId,
      attemptCount,
      queueType,
    );
    if (!completed) {
      await retryClaimedLpReconciliation(
        eventParticipantId,
        attemptCount,
        30,
        'Reconciliation state changed before completion',
        queueType,
      );
      return {
        status: 'retry',
        resolvedMatches: result.resolvedMatches,
        message: 'Reconciliation state changed before completion',
      };
    }
    return {
      status: 'resolved',
      resolvedMatches: result.resolvedMatches,
      message: 'LP reconciliation complete',
    };
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    return retry(message);
  }
}
