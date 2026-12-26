import {
  getEffectiveCourts,
  getExpectedMaxConsecutiveSitOuts,
  playersPerCourt,
} from './invariants';
import { mulberry32, shuffleWithRng } from './prng';
import { buildFourPlayerDoublesExactMatches } from './scheduler/exactSolver';
import {
  buildCourtMatchesAndCommitHistory,
  evaluateRolloutQuality,
  initDenseHistory,
  partitionRoundCandidates,
  refreshRoundCostTables,
  sortCanonicalPlayers,
} from './scheduler/history';
import { solveRoundJointly } from './scheduler/localSearch';
import { scoreDoublesMatchCost } from './scheduler/matchScoring';
import type { PairIndexMatch } from './scheduler/types';
import type { Player, Round, SessionConfig } from './types';

/**
 * Preserves `lockedRounds` verbatim as the schedule prefix and generates
 * remaining rounds up to `config.targetRounds` by balancing effective
 * appearances (`scheduledGames + gamesOffset`), bounding consecutive sit-outs,
 * and jointly optimizing player selection, partner novelty, opponent spread,
 * and court-group diversity across multiple deterministic rollouts.
 *
 * Returns a shallow copy of `lockedRounds` unchanged when no playable courts
 * exist or `lockedRounds.length >= config.targetRounds`.
 */
export function regenerateRemainingRounds(
  lockedRounds: readonly Round[],
  players: readonly Player[],
  config: SessionConfig,
): Round[] {
  const activePlayers = sortCanonicalPlayers(
    players.filter((player) => player.active),
  );
  const effectiveCourts = getEffectiveCourts(
    config.courtIds,
    activePlayers.length,
    config.mode,
  );

  if (effectiveCourts.length === 0 || config.targetRounds <= 0) {
    return [...lockedRounds];
  }

  const prefixRounds: Round[] = [...lockedRounds];

  if (lockedRounds.length >= config.targetRounds) {
    return prefixRounds;
  }

  const baseSeed = (config.seed + lockedRounds.length * 0x9e3779b9) >>> 0;
  const allowedSitOut = getExpectedMaxConsecutiveSitOuts(
    activePlayers.length,
    effectiveCourts.length,
    config.mode,
  );
  const slotsNeeded = effectiveCourts.length * playersPerCourt(config.mode);

  let startRound = lockedRounds.length;

  if (
    activePlayers.length === 4 &&
    config.mode === 'doubles' &&
    effectiveCourts.length === 1 &&
    lockedRounds.length === 0
  ) {
    const exactRng = mulberry32(baseSeed);
    const exactHistory = initDenseHistory(
      activePlayers,
      lockedRounds,
      config.mode,
      config.balanceTiers,
    );
    const exactCombos = buildFourPlayerDoublesExactMatches(exactRng);

    if (config.balanceTiers) {
      refreshRoundCostTables(exactHistory, 0, allowedSitOut, slotsNeeded);
      const scoreCombo = (c: PairIndexMatch): number =>
        scoreDoublesMatchCost(
          c.teamA[0] ?? 0,
          c.teamA[1] ?? 0,
          c.teamB[0] ?? 0,
          c.teamB[1] ?? 0,
          exactHistory,
        );
      // Prioritize tier-balanced pairings in early rounds while preserving
      // full 3-round partner coverage.
      exactCombos.sort((a, b) => scoreCombo(a) - scoreCombo(b));
    }

    const exactLimit = Math.min(3, config.targetRounds);

    for (let r = 0; r < exactLimit; r += 1) {
      const combo = exactCombos[r];

      if (combo !== undefined) {
        prefixRounds.push(
          buildCourtMatchesAndCommitHistory(
            r,
            [combo],
            effectiveCourts,
            exactHistory,
            allowedSitOut,
            false,
          ),
        );
      }
    }

    startRound = exactLimit;
  }

  if (startRound >= config.targetRounds) {
    return prefixRounds;
  }

  const remainingCount = config.targetRounds - startRound;
  const rolloutCount =
    effectiveCourts.length <= 2
      ? remainingCount > 20
        ? 4
        : 8
      : effectiveCourts.length === 3
        ? remainingCount > 20
          ? 3
          : 4
        : remainingCount > 20
          ? 2
          : 3;
  let bestSchedule: Round[] = prefixRounds;
  let bestQuality = Infinity;

  for (let attempt = 0; attempt < rolloutCount; attempt += 1) {
    const history = initDenseHistory(
      activePlayers,
      prefixRounds,
      config.mode,
      config.balanceTiers,
    );
    const attemptRng = mulberry32(
      (baseSeed + Math.imul(attempt, 0x85ebca6b)) >>> 0,
    );
    const noiseScale =
      attempt === 0 || config.mode !== 'doubles'
        ? 0
        : config.balanceTiers
          ? attempt <= 3
            ? 35
            : 70
          : attempt <= 3
            ? 250
            : 450;
    const candidateRounds: Round[] = [...prefixRounds];

    for (let r = startRound; r < config.targetRounds; r += 1) {
      refreshRoundCostTables(
        history,
        r,
        allowedSitOut,
        slotsNeeded,
        noiseScale,
        attemptRng,
      );
      const partition = partitionRoundCandidates(history, slotsNeeded);
      const candidates = solveRoundJointly(
        partition,
        effectiveCourts.length,
        history,
        attemptRng,
      );
      const orderedCandidates = shuffleWithRng(candidates, attemptRng);

      candidateRounds.push(
        buildCourtMatchesAndCommitHistory(
          r,
          orderedCandidates,
          effectiveCourts,
          history,
          allowedSitOut,
          true,
        ),
      );
    }

    const quality = evaluateRolloutQuality(history);

    if (quality < bestQuality) {
      bestQuality = quality;
      bestSchedule = candidateRounds;
    }
  }

  return bestSchedule;
}

export function generateSchedule(
  players: readonly Player[],
  config: SessionConfig,
): Round[] {
  return regenerateRemainingRounds([], players, config);
}
