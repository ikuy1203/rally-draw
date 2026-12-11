import { getEffectiveCourts, playersPerCourt } from './invariants';
import { mulberry32, shuffleWithRng } from './prng';
import type {
  CourtId,
  CourtMatch,
  Player,
  Round,
  SessionConfig,
  SkillTier,
  Team,
} from './types';

interface PairIndexMatch {
  readonly teamA: readonly number[];
  readonly teamB: readonly number[];
}

interface DenseHistory {
  readonly playerCount: number;
  readonly activePlayers: readonly Player[];
  readonly playerIndexById: ReadonlyMap<string, number>;
  readonly tierScores: Int32Array;
  readonly offsets: Int32Array;
  readonly scheduledGames: Int32Array;
  readonly consecutiveSitOuts: Int32Array;
  readonly partnerCounts: Int32Array;
  readonly opponentCounts: Int32Array;
  readonly lastRoundPartners: Uint8Array;
  readonly partnerCostTable: Int32Array;
  readonly opponentCostTable: Int32Array;
  readonly balanceTiers: boolean;
}

const BACK_TO_BACK_PARTNER_PENALTY = 10_000;
const PARTNER_REPEAT_WEIGHT = 500;
const OPPONENT_REPEAT_WEIGHT = 40;
const TEAM_BALANCE_WEIGHT = 25;
const PARTNER_MISMATCH_WEIGHT = 5;

function getTierScore(tier: SkillTier | undefined): number {
  switch (tier) {
    case 'A':
      return 3;
    case 'C':
      return 1;
    case 'B':
    case undefined:
      return 2;
  }
}

function getOffset(player: Player): number {
  if (
    player.gamesOffset === undefined ||
    !Number.isFinite(player.gamesOffset)
  ) {
    return 0;
  }

  return Math.trunc(player.gamesOffset);
}

function sortCanonicalPlayers(players: readonly Player[]): Player[] {
  const seen = new Set<string>();
  const unique: Player[] = [];

  for (const player of players) {
    if (!seen.has(player.id)) {
      seen.add(player.id);
      unique.push(player);
    }
  }

  return unique.sort((a, b) => a.number - b.number || a.id.localeCompare(b.id));
}

function initDenseHistory(
  activePlayers: readonly Player[],
  lockedRounds: readonly Round[],
  balanceTiers: boolean,
): DenseHistory {
  const m = activePlayers.length;
  const playerIndexById = new Map<string, number>();
  const tierScores = new Int32Array(m);
  const offsets = new Int32Array(m);
  const scheduledGames = new Int32Array(m);
  const consecutiveSitOuts = new Int32Array(m);
  const partnerCounts = new Int32Array(m * m);
  const opponentCounts = new Int32Array(m * m);
  const lastRoundPartners = new Uint8Array(m * m);
  const partnerCostTable = new Int32Array(m * m);
  const opponentCostTable = new Int32Array(m * m);

  for (let i = 0; i < m; i += 1) {
    const player = activePlayers[i];

    if (player !== undefined) {
      playerIndexById.set(player.id, i);
      tierScores[i] = getTierScore(player.tier);
      offsets[i] = getOffset(player);
    }
  }

  const playedInRound = new Uint8Array(m);
  const restedInRound = new Uint8Array(m);

  for (const round of lockedRounds) {
    playedInRound.fill(0);
    restedInRound.fill(0);
    lastRoundPartners.fill(0);

    for (const match of round.matches) {
      const teamAIds = match.teamA.playerIds;
      const teamBIds = match.teamB.playerIds;

      for (const playerId of teamAIds) {
        const idx = playerIndexById.get(playerId);

        if (idx !== undefined) {
          playedInRound[idx] = 1;
          scheduledGames[idx] = (scheduledGames[idx] ?? 0) + 1;
          consecutiveSitOuts[idx] = 0;
        }
      }

      for (const playerId of teamBIds) {
        const idx = playerIndexById.get(playerId);

        if (idx !== undefined) {
          playedInRound[idx] = 1;
          scheduledGames[idx] = (scheduledGames[idx] ?? 0) + 1;
          consecutiveSitOuts[idx] = 0;
        }
      }

      if (teamAIds.length === 2) {
        const idx0 = playerIndexById.get(teamAIds[0]);
        const idx1 = playerIndexById.get(teamAIds[1]);

        if (idx0 !== undefined && idx1 !== undefined) {
          const ab = idx0 * m + idx1;
          const ba = idx1 * m + idx0;
          lastRoundPartners[ab] = 1;
          lastRoundPartners[ba] = 1;
          partnerCounts[ab] = (partnerCounts[ab] ?? 0) + 1;
          partnerCounts[ba] = (partnerCounts[ba] ?? 0) + 1;
        }
      }

      if (teamBIds.length === 2) {
        const idx0 = playerIndexById.get(teamBIds[0]);
        const idx1 = playerIndexById.get(teamBIds[1]);

        if (idx0 !== undefined && idx1 !== undefined) {
          const ab = idx0 * m + idx1;
          const ba = idx1 * m + idx0;
          lastRoundPartners[ab] = 1;
          lastRoundPartners[ba] = 1;
          partnerCounts[ab] = (partnerCounts[ab] ?? 0) + 1;
          partnerCounts[ba] = (partnerCounts[ba] ?? 0) + 1;
        }
      }

      for (const aId of teamAIds) {
        const idxA = playerIndexById.get(aId);

        if (idxA === undefined) {
          continue;
        }

        for (const bId of teamBIds) {
          const idxB = playerIndexById.get(bId);

          if (idxB !== undefined) {
            const ab = idxA * m + idxB;
            const ba = idxB * m + idxA;
            opponentCounts[ab] = (opponentCounts[ab] ?? 0) + 1;
            opponentCounts[ba] = (opponentCounts[ba] ?? 0) + 1;
          }
        }
      }
    }

    for (const restId of round.restingPlayerIds) {
      const idx = playerIndexById.get(restId);

      if (idx !== undefined) {
        restedInRound[idx] = 1;
      }
    }

    for (let i = 0; i < m; i += 1) {
      if ((playedInRound[i] ?? 0) !== 0) {
        continue;
      }

      if ((restedInRound[i] ?? 0) !== 0) {
        consecutiveSitOuts[i] = (consecutiveSitOuts[i] ?? 0) + 1;
      } else {
        consecutiveSitOuts[i] = 0;
      }
    }
  }

  return {
    playerCount: m,
    activePlayers,
    playerIndexById,
    tierScores,
    offsets,
    scheduledGames,
    consecutiveSitOuts,
    partnerCounts,
    opponentCounts,
    lastRoundPartners,
    partnerCostTable,
    opponentCostTable,
    balanceTiers,
  };
}

function refreshRoundCostTables(history: DenseHistory): void {
  const m = history.playerCount;
  const partnerCounts = history.partnerCounts;
  const opponentCounts = history.opponentCounts;
  const lastRoundPartners = history.lastRoundPartners;
  const partnerCostTable = history.partnerCostTable;
  const opponentCostTable = history.opponentCostTable;
  const tierScores = history.tierScores;
  const balanceTiers = history.balanceTiers;

  for (let a = 0; a < m; a += 1) {
    const rowOffset = a * m;
    const tierA = tierScores[a] ?? 2;

    for (let b = a + 1; b < m; b += 1) {
      const ab = rowOffset + b;
      const ba = b * m + a;

      const pCount = partnerCounts[ab] ?? 0;
      const pDelta = 2 * pCount + 1;
      let pCost =
        ((lastRoundPartners[ab] ?? 0) !== 0
          ? BACK_TO_BACK_PARTNER_PENALTY
          : 0) +
        PARTNER_REPEAT_WEIGHT * pDelta;

      if (balanceTiers) {
        pCost +=
          PARTNER_MISMATCH_WEIGHT * Math.abs(tierA - (tierScores[b] ?? 2));
      }

      partnerCostTable[ab] = pCost;
      partnerCostTable[ba] = pCost;

      const oCount = opponentCounts[ab] ?? 0;
      const oCost = OPPONENT_REPEAT_WEIGHT * (2 * oCount + 1);
      opponentCostTable[ab] = oCost;
      opponentCostTable[ba] = oCost;
    }
  }
}

function scoreDoublesMatchCost(
  a0: number,
  a1: number,
  b0: number,
  b1: number,
  history: DenseHistory,
): number {
  const m = history.playerCount;
  const partnerCost = history.partnerCostTable;
  const opponentCost = history.opponentCostTable;

  let cost =
    (partnerCost[a0 * m + a1] ?? 0) +
    (partnerCost[b0 * m + b1] ?? 0) +
    (opponentCost[a0 * m + b0] ?? 0) +
    (opponentCost[a0 * m + b1] ?? 0) +
    (opponentCost[a1 * m + b0] ?? 0) +
    (opponentCost[a1 * m + b1] ?? 0);

  if (history.balanceTiers) {
    const tierScores = history.tierScores;
    const sumA = (tierScores[a0] ?? 2) + (tierScores[a1] ?? 2);
    const sumB = (tierScores[b0] ?? 2) + (tierScores[b1] ?? 2);
    cost += TEAM_BALANCE_WEIGHT * Math.abs(sumA - sumB);
  }

  return cost;
}

function scoreSinglesMatchCost(
  a: number,
  b: number,
  history: DenseHistory,
): number {
  const m = history.playerCount;
  let cost = history.opponentCostTable[a * m + b] ?? 0;

  if (history.balanceTiers) {
    cost +=
      TEAM_BALANCE_WEIGHT *
      Math.abs((history.tierScores[a] ?? 2) - (history.tierScores[b] ?? 2));
  }

  return cost;
}

function bestDoublesOptionCost(
  p0: number,
  p1: number,
  p2: number,
  p3: number,
  history: DenseHistory,
): number {
  const c0 = scoreDoublesMatchCost(p0, p1, p2, p3, history);
  const c1 = scoreDoublesMatchCost(p0, p2, p1, p3, history);
  const c2 = scoreDoublesMatchCost(p0, p3, p1, p2, history);

  return c0 <= c1 ? (c0 <= c2 ? c0 : c2) : c1 <= c2 ? c1 : c2;
}

function buildBestDoublesCandidate(
  p0: number,
  p1: number,
  p2: number,
  p3: number,
  history: DenseHistory,
): PairIndexMatch {
  const c0 = scoreDoublesMatchCost(p0, p1, p2, p3, history);
  const c1 = scoreDoublesMatchCost(p0, p2, p1, p3, history);
  const c2 = scoreDoublesMatchCost(p0, p3, p1, p2, history);

  if (c0 <= c1 && c0 <= c2) {
    return { teamA: [p0, p1], teamB: [p2, p3] };
  }

  if (c1 <= c2) {
    return { teamA: [p0, p2], teamB: [p1, p3] };
  }

  return { teamA: [p0, p3], teamB: [p1, p2] };
}

function solveTwoCourtsDoubles(
  selectedIndices: readonly number[],
  history: DenseHistory,
): PairIndexMatch[] {
  const p0 = selectedIndices[0];

  if (p0 === undefined || selectedIndices.length !== 8) {
    return [];
  }

  let bestCost = Infinity;
  let bestA0 = 0;
  let bestA1 = 0;
  let bestA2 = 0;
  let bestA3 = 0;
  let bestB0 = 0;
  let bestB1 = 0;
  let bestB2 = 0;
  let bestB3 = 0;

  for (let i = 1; i < 8; i += 1) {
    const pi = selectedIndices[i] ?? 0;

    for (let j = i + 1; j < 8; j += 1) {
      const pj = selectedIndices[j] ?? 0;

      for (let k = j + 1; k < 8; k += 1) {
        const pk = selectedIndices[k] ?? 0;

        let r0 = -1;
        let r1 = -1;
        let r2 = -1;
        let r3 = -1;
        let rCount = 0;

        for (let idx = 1; idx < 8; idx += 1) {
          if (idx !== i && idx !== j && idx !== k) {
            const pRem = selectedIndices[idx] ?? 0;

            if (rCount === 0) {
              r0 = pRem;
            } else if (rCount === 1) {
              r1 = pRem;
            } else if (rCount === 2) {
              r2 = pRem;
            } else {
              r3 = pRem;
            }

            rCount += 1;
          }
        }

        const costA0 = scoreDoublesMatchCost(p0, pi, pj, pk, history);
        const costA1 = scoreDoublesMatchCost(p0, pj, pi, pk, history);
        const costA2 = scoreDoublesMatchCost(p0, pk, pi, pj, history);

        let bestCostA = costA0;
        const a0 = p0;
        let a1 = pi;
        let a2 = pj;
        let a3 = pk;

        if (costA1 < bestCostA) {
          bestCostA = costA1;
          a1 = pj;
          a2 = pi;
          a3 = pk;
        }

        if (costA2 < bestCostA) {
          bestCostA = costA2;
          a1 = pk;
          a2 = pi;
          a3 = pj;
        }

        const costB0 = scoreDoublesMatchCost(r0, r1, r2, r3, history);
        const costB1 = scoreDoublesMatchCost(r0, r2, r1, r3, history);
        const costB2 = scoreDoublesMatchCost(r0, r3, r1, r2, history);

        let bestCostB = costB0;
        const b0 = r0;
        let b1 = r1;
        let b2 = r2;
        let b3 = r3;

        if (costB1 < bestCostB) {
          bestCostB = costB1;
          b1 = r2;
          b2 = r1;
          b3 = r3;
        }

        if (costB2 < bestCostB) {
          bestCostB = costB2;
          b1 = r3;
          b2 = r1;
          b3 = r2;
        }

        const totalCost = bestCostA + bestCostB;

        if (totalCost < bestCost) {
          bestCost = totalCost;
          bestA0 = a0;
          bestA1 = a1;
          bestA2 = a2;
          bestA3 = a3;
          bestB0 = b0;
          bestB1 = b1;
          bestB2 = b2;
          bestB3 = b3;
        }
      }
    }
  }

  return [
    { teamA: [bestA0, bestA1], teamB: [bestA2, bestA3] },
    { teamA: [bestB0, bestB1], teamB: [bestB2, bestB3] },
  ];
}

function solveMultiCourtDoubles(
  selectedIndices: readonly number[],
  courtCount: number,
  history: DenseHistory,
  rng: () => number,
): PairIndexMatch[] {
  const restarts = courtCount >= 3 ? 3 : 1;
  const groups = new Int32Array(courtCount * 4);
  const courtCosts = new Int32Array(courtCount);
  const bestGroups = new Int32Array(courtCount * 4);
  let globalBestCost = Infinity;

  for (let attempt = 0; attempt < restarts; attempt += 1) {
    const shuffled = shuffleWithRng(selectedIndices, rng);

    for (let c = 0; c < courtCount; c += 1) {
      const base = c * 4;
      const g0 = shuffled[base] ?? 0;
      const g1 = shuffled[base + 1] ?? 0;
      const g2 = shuffled[base + 2] ?? 0;
      const g3 = shuffled[base + 3] ?? 0;

      groups[base] = g0;
      groups[base + 1] = g1;
      groups[base + 2] = g2;
      groups[base + 3] = g3;
      courtCosts[c] = bestDoublesOptionCost(g0, g1, g2, g3, history);
    }

    const maxPasses = 25;

    for (let pass = 0; pass < maxPasses; pass += 1) {
      let bestDelta = 0;
      let bestC1 = -1;
      let bestIdx1 = 0;
      let bestC2 = -1;
      let bestIdx2 = 0;
      let bestNextCost1 = 0;
      let bestNextCost2 = 0;

      for (let c1 = 0; c1 < courtCount; c1 += 1) {
        const base1 = c1 * 4;
        const a0 = groups[base1] ?? 0;
        const a1 = groups[base1 + 1] ?? 0;
        const a2 = groups[base1 + 2] ?? 0;
        const a3 = groups[base1 + 3] ?? 0;
        const cost1 = courtCosts[c1] ?? 0;

        for (let c2 = c1 + 1; c2 < courtCount; c2 += 1) {
          const base2 = c2 * 4;
          const b0 = groups[base2] ?? 0;
          const b1 = groups[base2 + 1] ?? 0;
          const b2 = groups[base2 + 2] ?? 0;
          const b3 = groups[base2 + 3] ?? 0;
          const currentPairCost = cost1 + (courtCosts[c2] ?? 0);

          for (let idx1 = 0; idx1 < 4; idx1 += 1) {
            const p1 = idx1 === 0 ? a0 : idx1 === 1 ? a1 : idx1 === 2 ? a2 : a3;

            for (let idx2 = 0; idx2 < 4; idx2 += 1) {
              const p2 =
                idx2 === 0 ? b0 : idx2 === 1 ? b1 : idx2 === 2 ? b2 : b3;

              const nextCost1 = bestDoublesOptionCost(
                idx1 === 0 ? p2 : a0,
                idx1 === 1 ? p2 : a1,
                idx1 === 2 ? p2 : a2,
                idx1 === 3 ? p2 : a3,
                history,
              );
              const nextCost2 = bestDoublesOptionCost(
                idx2 === 0 ? p1 : b0,
                idx2 === 1 ? p1 : b1,
                idx2 === 2 ? p1 : b2,
                idx2 === 3 ? p1 : b3,
                history,
              );
              const delta = nextCost1 + nextCost2 - currentPairCost;

              if (delta < bestDelta) {
                bestDelta = delta;
                bestC1 = c1;
                bestIdx1 = idx1;
                bestC2 = c2;
                bestIdx2 = idx2;
                bestNextCost1 = nextCost1;
                bestNextCost2 = nextCost2;
              }
            }
          }
        }
      }

      if (bestC1 < 0) {
        break;
      }

      const pos1 = bestC1 * 4 + bestIdx1;
      const pos2 = bestC2 * 4 + bestIdx2;
      const tmp = groups[pos1] ?? 0;
      groups[pos1] = groups[pos2] ?? 0;
      groups[pos2] = tmp;
      courtCosts[bestC1] = bestNextCost1;
      courtCosts[bestC2] = bestNextCost2;
    }

    let totalCost = 0;

    for (let c = 0; c < courtCount; c += 1) {
      totalCost += courtCosts[c] ?? 0;
    }

    if (totalCost < globalBestCost) {
      globalBestCost = totalCost;
      bestGroups.set(groups);
    }
  }

  const result: PairIndexMatch[] = [];

  for (let c = 0; c < courtCount; c += 1) {
    const base = c * 4;
    result.push(
      buildBestDoublesCandidate(
        bestGroups[base] ?? 0,
        bestGroups[base + 1] ?? 0,
        bestGroups[base + 2] ?? 0,
        bestGroups[base + 3] ?? 0,
        history,
      ),
    );
  }

  return result;
}

function solveSinglesMatches(
  selectedIndices: readonly number[],
  courtCount: number,
  history: DenseHistory,
  rng: () => number,
): PairIndexMatch[] {
  if (courtCount === 1 && selectedIndices.length === 2) {
    const p0 = selectedIndices[0];
    const p1 = selectedIndices[1];

    if (p0 === undefined || p1 === undefined) {
      return [];
    }

    return [{ teamA: [p0], teamB: [p1] }];
  }

  if (courtCount === 2 && selectedIndices.length === 4) {
    const [p0, p1, p2, p3] = selectedIndices;

    if (
      p0 === undefined ||
      p1 === undefined ||
      p2 === undefined ||
      p3 === undefined
    ) {
      return [];
    }

    const c0 =
      scoreSinglesMatchCost(p0, p1, history) +
      scoreSinglesMatchCost(p2, p3, history);
    const c1 =
      scoreSinglesMatchCost(p0, p2, history) +
      scoreSinglesMatchCost(p1, p3, history);
    const c2 =
      scoreSinglesMatchCost(p0, p3, history) +
      scoreSinglesMatchCost(p1, p2, history);

    if (c0 <= c1 && c0 <= c2) {
      return [
        { teamA: [p0], teamB: [p1] },
        { teamA: [p2], teamB: [p3] },
      ];
    }

    if (c1 <= c2) {
      return [
        { teamA: [p0], teamB: [p2] },
        { teamA: [p1], teamB: [p3] },
      ];
    }

    return [
      { teamA: [p0], teamB: [p3] },
      { teamA: [p1], teamB: [p2] },
    ];
  }

  const restarts = courtCount >= 3 ? 3 : 1;
  const pairs = new Int32Array(courtCount * 2);
  const costs = new Int32Array(courtCount);
  const bestPairs = new Int32Array(courtCount * 2);
  let globalBestCost = Infinity;

  for (let attempt = 0; attempt < restarts; attempt += 1) {
    const shuffled = shuffleWithRng(selectedIndices, rng);

    for (let c = 0; c < courtCount; c += 1) {
      const a = shuffled[c * 2] ?? 0;
      const b = shuffled[c * 2 + 1] ?? 0;
      pairs[c * 2] = a;
      pairs[c * 2 + 1] = b;
      costs[c] = scoreSinglesMatchCost(a, b, history);
    }

    for (let pass = 0; pass < 25; pass += 1) {
      let bestDelta = 0;
      let bestC1 = -1;
      let bestI1 = 0;
      let bestC2 = -1;
      let bestI2 = 0;
      let bestCost1 = 0;
      let bestCost2 = 0;

      for (let c1 = 0; c1 < courtCount; c1 += 1) {
        const a0 = pairs[c1 * 2] ?? 0;
        const a1 = pairs[c1 * 2 + 1] ?? 0;
        const cost1 = costs[c1] ?? 0;

        for (let c2 = c1 + 1; c2 < courtCount; c2 += 1) {
          const b0 = pairs[c2 * 2] ?? 0;
          const b1 = pairs[c2 * 2 + 1] ?? 0;
          const currentCost = cost1 + (costs[c2] ?? 0);

          for (let i1 = 0; i1 < 2; i1 += 1) {
            const p1 = i1 === 0 ? a0 : a1;

            for (let i2 = 0; i2 < 2; i2 += 1) {
              const p2 = i2 === 0 ? b0 : b1;
              const nextCost1 = scoreSinglesMatchCost(
                i1 === 0 ? p2 : a0,
                i1 === 1 ? p2 : a1,
                history,
              );
              const nextCost2 = scoreSinglesMatchCost(
                i2 === 0 ? p1 : b0,
                i2 === 1 ? p1 : b1,
                history,
              );
              const delta = nextCost1 + nextCost2 - currentCost;

              if (delta < bestDelta) {
                bestDelta = delta;
                bestC1 = c1;
                bestI1 = i1;
                bestC2 = c2;
                bestI2 = i2;
                bestCost1 = nextCost1;
                bestCost2 = nextCost2;
              }
            }
          }
        }
      }

      if (bestC1 < 0) {
        break;
      }

      const pos1 = bestC1 * 2 + bestI1;
      const pos2 = bestC2 * 2 + bestI2;
      const tmp = pairs[pos1] ?? 0;
      pairs[pos1] = pairs[pos2] ?? 0;
      pairs[pos2] = tmp;
      costs[bestC1] = bestCost1;
      costs[bestC2] = bestCost2;
    }

    let totalCost = 0;

    for (let c = 0; c < courtCount; c += 1) {
      totalCost += costs[c] ?? 0;
    }

    if (totalCost < globalBestCost) {
      globalBestCost = totalCost;
      bestPairs.set(pairs);
    }
  }

  const result: PairIndexMatch[] = [];

  for (let c = 0; c < courtCount; c += 1) {
    result.push({
      teamA: [bestPairs[c * 2] ?? 0],
      teamB: [bestPairs[c * 2 + 1] ?? 0],
    });
  }

  return result;
}

function toTeam(
  indices: readonly number[],
  activePlayers: readonly Player[],
): Team {
  if (indices.length === 2) {
    const p0 = activePlayers[indices[0] ?? 0];
    const p1 = activePlayers[indices[1] ?? 0];

    if (p0 !== undefined && p1 !== undefined) {
      return { playerIds: [p0.id, p1.id] };
    }
  }

  const solo = activePlayers[indices[0] ?? 0];

  if (solo === undefined) {
    throw new Error('Cannot construct empty Team');
  }

  return { playerIds: [solo.id] };
}

function buildCourtMatchesAndCommitHistory(
  roundIndex: number,
  candidates: readonly PairIndexMatch[],
  effectiveCourts: readonly CourtId[],
  history: DenseHistory,
): Round {
  const m = history.playerCount;
  const played = new Uint8Array(m);
  const matches: CourtMatch[] = [];

  history.lastRoundPartners.fill(0);

  for (let i = 0; i < effectiveCourts.length; i += 1) {
    const courtId = effectiveCourts[i];
    const cand = candidates[i];

    if (courtId === undefined || cand === undefined) {
      continue;
    }

    const teamA = toTeam(cand.teamA, history.activePlayers);
    const teamB = toTeam(cand.teamB, history.activePlayers);

    matches.push({
      matchId: `r${roundIndex}-${courtId}`,
      courtId,
      teamA,
      teamB,
    });

    for (const idx of cand.teamA) {
      played[idx] = 1;
      history.scheduledGames[idx] = (history.scheduledGames[idx] ?? 0) + 1;
      history.consecutiveSitOuts[idx] = 0;
    }

    for (const idx of cand.teamB) {
      played[idx] = 1;
      history.scheduledGames[idx] = (history.scheduledGames[idx] ?? 0) + 1;
      history.consecutiveSitOuts[idx] = 0;
    }

    if (cand.teamA.length === 2) {
      const a0 = cand.teamA[0];
      const a1 = cand.teamA[1];

      if (a0 !== undefined && a1 !== undefined) {
        const ab = a0 * m + a1;
        const ba = a1 * m + a0;
        history.lastRoundPartners[ab] = 1;
        history.lastRoundPartners[ba] = 1;
        history.partnerCounts[ab] = (history.partnerCounts[ab] ?? 0) + 1;
        history.partnerCounts[ba] = (history.partnerCounts[ba] ?? 0) + 1;
      }
    }

    if (cand.teamB.length === 2) {
      const b0 = cand.teamB[0];
      const b1 = cand.teamB[1];

      if (b0 !== undefined && b1 !== undefined) {
        const ab = b0 * m + b1;
        const ba = b1 * m + b0;
        history.lastRoundPartners[ab] = 1;
        history.lastRoundPartners[ba] = 1;
        history.partnerCounts[ab] = (history.partnerCounts[ab] ?? 0) + 1;
        history.partnerCounts[ba] = (history.partnerCounts[ba] ?? 0) + 1;
      }
    }

    for (const idxA of cand.teamA) {
      for (const idxB of cand.teamB) {
        const ab = idxA * m + idxB;
        const ba = idxB * m + idxA;
        history.opponentCounts[ab] = (history.opponentCounts[ab] ?? 0) + 1;
        history.opponentCounts[ba] = (history.opponentCounts[ba] ?? 0) + 1;
      }
    }
  }

  const restingPlayerIds: string[] = [];

  for (let i = 0; i < m; i += 1) {
    if ((played[i] ?? 0) === 0) {
      const player = history.activePlayers[i];

      if (player !== undefined) {
        restingPlayerIds.push(player.id);
      }

      history.consecutiveSitOuts[i] = (history.consecutiveSitOuts[i] ?? 0) + 1;
    }
  }

  return {
    roundIndex,
    matches,
    restingPlayerIds,
  };
}

function buildFourPlayerDoublesExactMatches(
  rng: () => number,
): PairIndexMatch[] {
  const shuffledIndices = shuffleWithRng([0, 1, 2, 3], rng);
  const [p0, p1, p2, p3] = shuffledIndices;

  if (
    p0 === undefined ||
    p1 === undefined ||
    p2 === undefined ||
    p3 === undefined
  ) {
    return [];
  }

  const combos: readonly PairIndexMatch[] = [
    { teamA: [p0, p1], teamB: [p2, p3] },
    { teamA: [p0, p2], teamB: [p1, p3] },
    { teamA: [p0, p3], teamB: [p1, p2] },
  ];

  return shuffleWithRng(combos, rng);
}

/**
 * Preserves `lockedRounds` verbatim as the schedule prefix and generates
 * remaining rounds up to `config.targetRounds` by balancing effective
 * appearances (`scheduledGames + gamesOffset`) across active players.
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

  const rounds: Round[] = [...lockedRounds];

  if (lockedRounds.length >= config.targetRounds) {
    return rounds;
  }

  const history = initDenseHistory(
    activePlayers,
    lockedRounds,
    config.balanceTiers,
  );
  const rng = mulberry32(config.seed + lockedRounds.length * 0x9e3779b9);

  let startRound = lockedRounds.length;

  if (
    activePlayers.length === 4 &&
    config.mode === 'doubles' &&
    effectiveCourts.length === 1 &&
    lockedRounds.length === 0
  ) {
    const exactCombos = buildFourPlayerDoublesExactMatches(rng);

    if (config.balanceTiers) {
      refreshRoundCostTables(history);
      const scoreCombo = (c: PairIndexMatch): number =>
        scoreDoublesMatchCost(
          c.teamA[0] ?? 0,
          c.teamA[1] ?? 0,
          c.teamB[0] ?? 0,
          c.teamB[1] ?? 0,
          history,
        );
      // Prioritize tier-balanced pairings in early rounds while preserving
      // full 3-round partner coverage.
      exactCombos.sort((a, b) => scoreCombo(a) - scoreCombo(b));
    }

    const exactLimit = Math.min(3, config.targetRounds);

    for (let r = 0; r < exactLimit; r += 1) {
      const combo = exactCombos[r];

      if (combo !== undefined) {
        rounds.push(
          buildCourtMatchesAndCommitHistory(
            r,
            [combo],
            effectiveCourts,
            history,
          ),
        );
      }
    }

    startRound = exactLimit;
  }

  const m = activePlayers.length;
  const slotsNeeded = effectiveCourts.length * playersPerCourt(config.mode);
  const playerOrder = Array.from({ length: m }, (_, i) => i);
  const tieValues = new Float64Array(m);

  for (let r = startRound; r < config.targetRounds; r += 1) {
    refreshRoundCostTables(history);

    for (let i = 0; i < m; i += 1) {
      tieValues[i] = rng();
    }

    playerOrder.sort((idxA, idxB) => {
      const effA =
        (history.scheduledGames[idxA] ?? 0) + (history.offsets[idxA] ?? 0);
      const effB =
        (history.scheduledGames[idxB] ?? 0) + (history.offsets[idxB] ?? 0);

      if (effA !== effB) {
        return effA - effB;
      }

      const sitA = history.consecutiveSitOuts[idxA] ?? 0;
      const sitB = history.consecutiveSitOuts[idxB] ?? 0;

      if (sitA !== sitB) {
        return sitB - sitA;
      }

      return (tieValues[idxA] ?? 0) - (tieValues[idxB] ?? 0);
    });

    const selected = shuffleWithRng(playerOrder.slice(0, slotsNeeded), rng);

    let candidates: PairIndexMatch[];

    if (config.mode === 'singles') {
      candidates = solveSinglesMatches(
        selected,
        effectiveCourts.length,
        history,
        rng,
      );
    } else if (effectiveCourts.length === 1 && selected.length === 4) {
      const [s0, s1, s2, s3] = selected;

      if (
        s0 !== undefined &&
        s1 !== undefined &&
        s2 !== undefined &&
        s3 !== undefined
      ) {
        candidates = [buildBestDoublesCandidate(s0, s1, s2, s3, history)];
      } else {
        candidates = [];
      }
    } else if (effectiveCourts.length === 2 && selected.length === 8) {
      candidates = solveTwoCourtsDoubles(selected, history);
    } else {
      candidates = solveMultiCourtDoubles(
        selected,
        effectiveCourts.length,
        history,
        rng,
      );
    }

    const orderedCandidates = shuffleWithRng(candidates, rng);

    rounds.push(
      buildCourtMatchesAndCommitHistory(
        r,
        orderedCandidates,
        effectiveCourts,
        history,
      ),
    );
  }

  return rounds;
}

export function generateSchedule(
  players: readonly Player[],
  config: SessionConfig,
): Round[] {
  return regenerateRemainingRounds([], players, config);
}
