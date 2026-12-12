import { getExpectedMaxConsecutiveSitOuts } from './invariants';
import type {
  FairnessMetrics,
  MatchMode,
  Player,
  PlayerStats,
  Round,
} from './types';

interface MutablePlayerAccumulator {
  gamesScheduled: number;
  completedMatches: number;
  restCount: number;
  currentRestStreak: number;
  maxConsecutiveRests: number;
  wins: number;
  losses: number;
  draws: number;
  pointsFor: number;
  pointsAgainst: number;
}

function makePairKey(a: string, b: string): string {
  return a < b ? `${a}\0${b}` : `${b}\0${a}`;
}

export function calculatePlayerStats(
  players: readonly Player[],
  rounds: readonly Round[],
): PlayerStats[] {
  const accMap = new Map<string, MutablePlayerAccumulator>();

  for (const player of players) {
    accMap.set(player.id, {
      gamesScheduled: 0,
      completedMatches: 0,
      restCount: 0,
      currentRestStreak: 0,
      maxConsecutiveRests: 0,
      wins: 0,
      losses: 0,
      draws: 0,
      pointsFor: 0,
      pointsAgainst: 0,
    });
  }

  for (const round of rounds) {
    const playedThisRound = new Set<string>();
    const restedThisRound = new Set<string>(round.restingPlayerIds);

    for (const match of round.matches) {
      const score = match.score;

      for (const playerId of match.teamA.playerIds) {
        playedThisRound.add(playerId);
        const acc = accMap.get(playerId);

        if (acc !== undefined) {
          acc.gamesScheduled += 1;
          acc.currentRestStreak = 0;

          if (score !== undefined) {
            acc.completedMatches += 1;
            acc.pointsFor += score.teamAScore;
            acc.pointsAgainst += score.teamBScore;

            if (score.teamAScore > score.teamBScore) {
              acc.wins += 1;
            } else if (score.teamAScore < score.teamBScore) {
              acc.losses += 1;
            } else {
              acc.draws += 1;
            }
          }
        }
      }

      for (const playerId of match.teamB.playerIds) {
        playedThisRound.add(playerId);
        const acc = accMap.get(playerId);

        if (acc !== undefined) {
          acc.gamesScheduled += 1;
          acc.currentRestStreak = 0;

          if (score !== undefined) {
            acc.completedMatches += 1;
            acc.pointsFor += score.teamBScore;
            acc.pointsAgainst += score.teamAScore;

            if (score.teamBScore > score.teamAScore) {
              acc.wins += 1;
            } else if (score.teamBScore < score.teamAScore) {
              acc.losses += 1;
            } else {
              acc.draws += 1;
            }
          }
        }
      }
    }

    for (const [playerId, acc] of accMap) {
      if (playedThisRound.has(playerId)) {
        continue;
      }

      if (restedThisRound.has(playerId)) {
        acc.restCount += 1;
        acc.currentRestStreak += 1;
        acc.maxConsecutiveRests = Math.max(
          acc.maxConsecutiveRests,
          acc.currentRestStreak,
        );
      } else {
        acc.currentRestStreak = 0;
      }
    }
  }

  return players.map((player) => {
    const acc = accMap.get(player.id);

    if (acc === undefined) {
      return {
        playerId: player.id,
        gamesScheduled: 0,
        completedMatches: 0,
        restCount: 0,
        maxConsecutiveRests: 0,
        wins: 0,
        losses: 0,
        draws: 0,
        pointsFor: 0,
        pointsAgainst: 0,
        pointDiff: 0,
        winRate: 0,
      };
    }

    return {
      playerId: player.id,
      gamesScheduled: acc.gamesScheduled,
      completedMatches: acc.completedMatches,
      restCount: acc.restCount,
      maxConsecutiveRests: acc.maxConsecutiveRests,
      wins: acc.wins,
      losses: acc.losses,
      draws: acc.draws,
      pointsFor: acc.pointsFor,
      pointsAgainst: acc.pointsAgainst,
      pointDiff: acc.pointsFor - acc.pointsAgainst,
      winRate: acc.completedMatches > 0 ? acc.wins / acc.completedMatches : 0,
    };
  });
}

/**
 * Evaluates schedule fairness and structural integrity.
 *
 * Active-player metrics (`minGames`, `maxGames`, `gamesSpread`,
 * `maxConsecutiveSitOuts`, `totalPossiblePartnerPairs`,
 * `uncoveredPartnerPairs`, `partnerCoverageRate`, `totalPossibleOpponentPairs`,
 * `uncoveredOpponentPairs`, and `opponentCoverageRate`) are scoped to currently
 * active players. `minGames` and `maxGames` report raw scheduled appearances,
 * whereas `gamesSpread` uses `gamesOffset`-adjusted effective counts so late
 * joiners and returning break players do not inflate spread health.
 *
 * Whole-schedule match audits (`allowedConsecutiveSitOuts`,
 * `backToBackPartnerRepeats`, `maxPartnerPairCount`, `maxOpponentPairCount`,
 * and `hasIntraRoundDuplicate`) inspect every round as scheduled, including
 * matches with inactive or removed players.
 */
export function evaluateFairness(
  players: readonly Player[],
  rounds: readonly Round[],
  mode: MatchMode,
): FairnessMetrics {
  const activePlayers = players.filter((player) => player.active);
  const activeIds = new Set(activePlayers.map((player) => player.id));
  const stats = calculatePlayerStats(activePlayers, rounds);

  const partnerCounts = new Map<string, number>();
  const opponentCounts = new Map<string, number>();
  const coveredActivePartnerPairs = new Set<string>();
  const coveredActiveOpponentPairs = new Set<string>();

  let prevRoundPartners = new Set<string>();
  let backToBackPartnerRepeats = 0;
  let hasIntraRoundDuplicate = false;
  let allowedConsecutiveSitOuts = 0;

  for (const round of rounds) {
    const seenInRound = new Set<string>();
    const currentRoundPartners = new Set<string>();
    let playingCount = 0;

    for (const match of round.matches) {
      const teamAIds = match.teamA.playerIds;
      const teamBIds = match.teamB.playerIds;
      playingCount += teamAIds.length + teamBIds.length;

      for (const playerId of [...teamAIds, ...teamBIds]) {
        if (seenInRound.has(playerId)) {
          hasIntraRoundDuplicate = true;
        }

        seenInRound.add(playerId);
      }

      if (teamAIds.length === 2 && teamAIds[0] !== teamAIds[1]) {
        const keyA = makePairKey(teamAIds[0], teamAIds[1]);
        currentRoundPartners.add(keyA);
        partnerCounts.set(keyA, (partnerCounts.get(keyA) ?? 0) + 1);

        if (activeIds.has(teamAIds[0]) && activeIds.has(teamAIds[1])) {
          coveredActivePartnerPairs.add(keyA);
        }
      }

      if (teamBIds.length === 2 && teamBIds[0] !== teamBIds[1]) {
        const keyB = makePairKey(teamBIds[0], teamBIds[1]);
        currentRoundPartners.add(keyB);
        partnerCounts.set(keyB, (partnerCounts.get(keyB) ?? 0) + 1);

        if (activeIds.has(teamBIds[0]) && activeIds.has(teamBIds[1])) {
          coveredActivePartnerPairs.add(keyB);
        }
      }

      for (const aId of teamAIds) {
        for (const bId of teamBIds) {
          if (aId === bId) {
            continue;
          }

          const oppKey = makePairKey(aId, bId);
          opponentCounts.set(oppKey, (opponentCounts.get(oppKey) ?? 0) + 1);

          if (activeIds.has(aId) && activeIds.has(bId)) {
            coveredActiveOpponentPairs.add(oppKey);
          }
        }
      }
    }

    for (const restId of round.restingPlayerIds) {
      if (seenInRound.has(restId)) {
        hasIntraRoundDuplicate = true;
      }

      seenInRound.add(restId);
    }

    const roundActiveCount = playingCount + round.restingPlayerIds.length;
    const roundAllowed = getExpectedMaxConsecutiveSitOuts(
      roundActiveCount,
      round.matches.length,
      mode,
    );
    allowedConsecutiveSitOuts = Math.max(
      allowedConsecutiveSitOuts,
      roundAllowed,
    );

    for (const pairKey of currentRoundPartners) {
      if (prevRoundPartners.has(pairKey)) {
        backToBackPartnerRepeats += 1;
      }
    }

    prevRoundPartners = currentRoundPartners;
  }

  const offsetById = new Map<string, number>();

  for (const player of activePlayers) {
    const offset =
      player.gamesOffset !== undefined && Number.isFinite(player.gamesOffset)
        ? Math.trunc(player.gamesOffset)
        : 0;
    offsetById.set(player.id, offset);
  }

  let minGames = stats.length > 0 && rounds.length > 0 ? Infinity : 0;
  let maxGames = 0;
  let minEffectiveGames = stats.length > 0 && rounds.length > 0 ? Infinity : 0;
  let maxEffectiveGames = stats.length > 0 && rounds.length > 0 ? -Infinity : 0;
  let maxConsecutiveSitOuts = 0;

  for (const s of stats) {
    if (rounds.length > 0) {
      minGames = Math.min(minGames, s.gamesScheduled);
      maxGames = Math.max(maxGames, s.gamesScheduled);
      const effectiveGames =
        s.gamesScheduled + (offsetById.get(s.playerId) ?? 0);
      minEffectiveGames = Math.min(minEffectiveGames, effectiveGames);
      maxEffectiveGames = Math.max(maxEffectiveGames, effectiveGames);
      maxConsecutiveSitOuts = Math.max(
        maxConsecutiveSitOuts,
        s.maxConsecutiveRests,
      );
    }
  }

  if (!Number.isFinite(minGames)) {
    minGames = 0;
  }

  if (!Number.isFinite(minEffectiveGames)) {
    minEffectiveGames = 0;
  }

  if (!Number.isFinite(maxEffectiveGames)) {
    maxEffectiveGames = 0;
  }

  let maxPartnerPairCount = 0;

  for (const count of partnerCounts.values()) {
    maxPartnerPairCount = Math.max(maxPartnerPairCount, count);
  }

  let maxOpponentPairCount = 0;

  for (const count of opponentCounts.values()) {
    maxOpponentPairCount = Math.max(maxOpponentPairCount, count);
  }

  const n = activePlayers.length;
  const totalPossiblePartnerPairs =
    mode === 'doubles' && n >= 2 ? (n * (n - 1)) / 2 : 0;
  const uncoveredPartnerPairs = Math.max(
    0,
    totalPossiblePartnerPairs - coveredActivePartnerPairs.size,
  );
  const partnerCoverageRate =
    totalPossiblePartnerPairs > 0
      ? coveredActivePartnerPairs.size / totalPossiblePartnerPairs
      : 0;

  const totalPossibleOpponentPairs = n >= 2 ? (n * (n - 1)) / 2 : 0;
  const uncoveredOpponentPairs = Math.max(
    0,
    totalPossibleOpponentPairs - coveredActiveOpponentPairs.size,
  );
  const opponentCoverageRate =
    totalPossibleOpponentPairs > 0
      ? coveredActiveOpponentPairs.size / totalPossibleOpponentPairs
      : 0;

  return {
    minGames,
    maxGames,
    gamesSpread:
      rounds.length > 0 && stats.length > 0
        ? maxEffectiveGames - minEffectiveGames
        : 0,
    maxConsecutiveSitOuts,
    allowedConsecutiveSitOuts,
    backToBackPartnerRepeats,
    uncoveredPartnerPairs,
    totalPossiblePartnerPairs,
    partnerCoverageRate,
    uncoveredOpponentPairs,
    totalPossibleOpponentPairs,
    opponentCoverageRate,
    maxPartnerPairCount,
    maxOpponentPairCount,
    hasIntraRoundDuplicate,
  };
}
