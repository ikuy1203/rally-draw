import {
  getEffectiveCourts,
  type Player,
  type Round,
  type SessionConfig,
} from '@/domain';
import { isCourtId } from '../playerValidation';

export function prunePlayedRoundIndices(
  indices: readonly number[],
  totalRounds: number,
): number[] {
  if (totalRounds <= 0) {
    return [];
  }

  const unique = new Set<number>();

  for (const idx of indices) {
    if (Number.isInteger(idx) && idx >= 0 && idx < totalRounds) {
      unique.add(idx);
    }
  }

  return Array.from(unique).sort((a, b) => a - b);
}

export function addPlayedRoundIndex(
  indices: readonly number[],
  index: number,
  totalRounds: number,
): number[] {
  const pruned = prunePlayedRoundIndices(indices, totalRounds);

  if (!Number.isInteger(index) || index < 0 || index >= totalRounds) {
    return pruned;
  }

  if (pruned.includes(index)) {
    return pruned;
  }

  return [...pruned, index].sort((a, b) => a - b);
}

export function getLockedRounds(
  rounds: readonly Round[],
  playedRoundIndices: readonly number[] = [],
): Round[] {
  let lastLockedIndex = -1;

  for (let i = 0; i < rounds.length; i += 1) {
    const round = rounds[i];

    if (round?.matches.some((match) => match.score !== undefined)) {
      lastLockedIndex = i;
    }
  }

  for (const idx of playedRoundIndices) {
    if (Number.isInteger(idx) && idx >= 0 && idx < rounds.length) {
      lastLockedIndex = Math.max(lastLockedIndex, idx);
    }
  }

  if (lastLockedIndex < 0) {
    return [];
  }

  return rounds.slice(0, lastLockedIndex + 1);
}

/**
 * Returns the number of locked rounds, where rounds `0..lastLockedIndex`
 * (covering the highest scored or played round index) form the locked prefix.
 */
export function getLockedRoundsCount(
  rounds: readonly Round[],
  playedRoundIndices: readonly number[],
): number {
  return getLockedRounds(rounds, playedRoundIndices).length;
}

export function countScheduledGamesForPlayer(
  playerId: string,
  rounds: readonly Round[],
): number {
  let count = 0;

  for (const round of rounds) {
    for (const match of round.matches) {
      if (
        match.teamA.playerIds.includes(playerId) ||
        match.teamB.playerIds.includes(playerId)
      ) {
        count += 1;
      }
    }
  }

  return count;
}

export function computeMinActiveEffectiveGames(
  players: readonly Player[],
  lockedRounds: readonly Round[],
): number {
  const activePlayers = players.filter((player) => player.active);

  if (activePlayers.length === 0) {
    return 0;
  }

  const scheduledCounts = new Map<string, number>();

  for (const round of lockedRounds) {
    for (const match of round.matches) {
      for (const playerId of match.teamA.playerIds) {
        scheduledCounts.set(playerId, (scheduledCounts.get(playerId) ?? 0) + 1);
      }

      for (const playerId of match.teamB.playerIds) {
        scheduledCounts.set(playerId, (scheduledCounts.get(playerId) ?? 0) + 1);
      }
    }
  }

  let minEffective = Infinity;

  for (const player of activePlayers) {
    const effective =
      (scheduledCounts.get(player.id) ?? 0) + (player.gamesOffset ?? 0);
    minEffective = Math.min(minEffective, effective);
  }

  return Number.isFinite(minEffective) ? minEffective : 0;
}

export function roundsMatchConfig(
  rounds: readonly Round[],
  players: readonly Player[],
  config: SessionConfig,
): boolean {
  if (rounds.length > config.targetRounds) {
    return false;
  }

  const activeCount = players.filter((p) => p.active).length;
  const effectiveCourts = getEffectiveCourts(
    config.courtIds,
    activeCount,
    config.mode,
  );

  if (effectiveCourts.length > 0 && rounds.length !== config.targetRounds) {
    return false;
  }

  if (rounds.length === 0) {
    return true;
  }

  const expectedPerTeam = config.mode === 'doubles' ? 2 : 1;

  return rounds.every(
    (round) =>
      round.matches.length > 0 &&
      round.matches.every(
        (match) =>
          isCourtId(match.courtId) &&
          match.teamA.playerIds.length === expectedPerTeam &&
          match.teamB.playerIds.length === expectedPerTeam,
      ),
  );
}
