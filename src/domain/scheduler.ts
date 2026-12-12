import {
  getEffectiveCourts,
  getExpectedMaxConsecutiveSitOuts,
  playersPerCourt,
} from './invariants';
import { mulberry32, shuffleWithRng } from './prng';
import type {
  CourtId,
  CourtMatch,
  MatchMode,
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

interface RoundCandidatesPartition {
  readonly mandatory: readonly number[];
  readonly boundaryPool: readonly number[];
  readonly boundaryNeed: number;
}

interface DenseHistory {
  readonly playerCount: number;
  readonly activePlayers: readonly Player[];
  readonly playerIndexById: ReadonlyMap<string, number>;
  readonly tierScores: Int32Array;
  readonly offsets: Int32Array;
  readonly scheduledGames: Int32Array;
  readonly consecutiveSitOuts: Int32Array;
  readonly consecutivePlays: Int32Array;
  readonly multiSitOutCounts: Int32Array;
  readonly partnerCounts: Int32Array;
  readonly opponentCounts: Int32Array;
  readonly coAppearanceCounts: Int32Array;
  readonly lastRoundPartners: Uint8Array;
  readonly lastRoundOpponents: Uint8Array;
  readonly lastPartnerRound: Int32Array;
  readonly lastOpponentRound: Int32Array;
  readonly pastQuartetMasks: number[];
  readonly pastQuartetRounds: number[];
  readonly pastQuartetPlayers: number[];
  readonly tripleCostTable: Int32Array;
  readonly partnerCostTable: Int32Array;
  readonly opponentCostTable: Int32Array;
  readonly playerSelectDelta: Int32Array;
  // Per-history buffer for 1- and 2-court solvers to avoid heap allocations
  // without sharing mutable module-level state across calls.
  readonly scratchQuartet: Int32Array;
  readonly mode: MatchMode;
  readonly balanceTiers: boolean;
  overMaxSitOutEvents: number;
  backToBackPartnerEvents: number;
  backToBackSinglesOpponentEvents: number;
  quartetSame4Events: number;
  quartetSame3Events: number;
  tierImbalanceSqSum: number;
}

const OVER_MAX_SIT_OUT_PENALTY = 200_000;
const MULTI_SIT_OUT_BASE_PENALTY = 25;
const MULTI_SIT_OUT_REPEAT_WEIGHT = 45;
const CONSECUTIVE_SIT_OUT_BASE_WEIGHT = 10;
const CONSECUTIVE_PLAY_FATIGUE_WEIGHT = 20;

const BACK_TO_BACK_PARTNER_PENALTY = 30_000;
const PARTNER_REPEAT_WEIGHT = 1_200;
const PARTNER_RECENCY_WEIGHT = 300;
const OPPONENT_REPEAT_WEIGHT = 90;
const OPPONENT_RECENCY_WEIGHT = 220;
const CO_APPEARANCE_WEIGHT = 35;

const TRIPLE_OVERLAP_BASE_PENALTY = 225;
const TRIPLE_OVERLAP_RECENCY_WEIGHT = 150;

const SINGLES_BACK_TO_BACK_OPPONENT_PENALTY = 20_000;
const SINGLES_OPPONENT_REPEAT_WEIGHT = 1_200;
const SINGLES_OPPONENT_RECENCY_WEIGHT = 600;

const TEAM_BALANCE_LINEAR_WEIGHT = 160;
const TEAM_BALANCE_QUAD_WEIGHT = 120;
// Penalize >= 3 tier-point gaps (e.g., A+A vs C+C) above partner-repeat and
// quartet-novelty weights while keeping sit-out and back-to-back constraints higher priority.
const TEAM_BALANCE_BLOWOUT_WEIGHT = 3_000;
const PARTNER_MISMATCH_WEIGHT = 15;

const MAX_EXACT_SUBSETS_SINGLE_COURT = 1_500;
const MAX_EXACT_SUBSETS_TWO_COURT_DOUBLES = 60;
const MAX_EXACT_SUBSETS_TWO_COURT_SINGLES = 300;

function computeTeamBalancePenalty(diff: number): number {
  const excessDiff = Math.max(0, diff - 2);

  return (
    diff * (TEAM_BALANCE_LINEAR_WEIGHT + TEAM_BALANCE_QUAD_WEIGHT * diff) +
    excessDiff * excessDiff * TEAM_BALANCE_BLOWOUT_WEIGHT
  );
}

function popcount32(value: number): number {
  let v = value | 0;
  v -= (v >>> 1) & 0x55555555;
  v = (v & 0x33333333) + ((v >>> 2) & 0x33333333);

  return (Math.imul((v + (v >>> 4)) & 0x0f0f0f0f, 0x01010101) >>> 24) & 0xff;
}

function addSymmetricTripleCost(
  table: Int32Array,
  m: number,
  m2: number,
  x: number,
  y: number,
  z: number,
  weight: number,
): void {
  const i0 = x * m2 + y * m + z;
  const i1 = x * m2 + z * m + y;
  const i2 = y * m2 + x * m + z;
  const i3 = y * m2 + z * m + x;
  const i4 = z * m2 + x * m + y;
  const i5 = z * m2 + y * m + x;

  table[i0] = (table[i0] ?? 0) + weight;
  table[i1] = (table[i1] ?? 0) + weight;
  table[i2] = (table[i2] ?? 0) + weight;
  table[i3] = (table[i3] ?? 0) + weight;
  table[i4] = (table[i4] ?? 0) + weight;
  table[i5] = (table[i5] ?? 0) + weight;
}

function binomialBounded(n: number, k: number, cap: number): number {
  if (k < 0 || k > n) {
    return 0;
  }

  const effectiveK = Math.min(k, n - k);
  let result = 1;

  for (let i = 1; i <= effectiveK; i += 1) {
    result = Math.trunc((result * (n - effectiveK + i)) / i);

    if (result > cap) {
      return cap + 1;
    }
  }

  return result;
}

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

function recordSymmetricPair(
  lastRoundFlags: Uint8Array,
  counts: Int32Array,
  lastRound: Int32Array,
  m: number,
  a: number,
  b: number,
  roundIndex: number,
): void {
  if (a === b) {
    return;
  }

  const ab = a * m + b;
  const ba = b * m + a;
  lastRoundFlags[ab] = 1;
  lastRoundFlags[ba] = 1;
  counts[ab] = (counts[ab] ?? 0) + 1;
  counts[ba] = (counts[ba] ?? 0) + 1;
  lastRound[ab] = roundIndex;
  lastRound[ba] = roundIndex;
}

function recordCoAppearances(
  coAppearanceCounts: Int32Array,
  m: number,
  indices: readonly number[],
): void {
  for (let i = 0; i < indices.length; i += 1) {
    const u = indices[i] ?? 0;

    for (let j = i + 1; j < indices.length; j += 1) {
      const v = indices[j] ?? 0;

      if (u !== v) {
        const uv = u * m + v;
        const vu = v * m + u;
        coAppearanceCounts[uv] = (coAppearanceCounts[uv] ?? 0) + 1;
        coAppearanceCounts[vu] = (coAppearanceCounts[vu] ?? 0) + 1;
      }
    }
  }
}

function initDenseHistory(
  activePlayers: readonly Player[],
  lockedRounds: readonly Round[],
  mode: MatchMode,
  balanceTiers: boolean,
): DenseHistory {
  const m = activePlayers.length;
  const playerIndexById = new Map<string, number>();
  const tierScores = new Int32Array(m);
  const offsets = new Int32Array(m);
  const scheduledGames = new Int32Array(m);
  const consecutiveSitOuts = new Int32Array(m);
  const consecutivePlays = new Int32Array(m);
  const multiSitOutCounts = new Int32Array(m);
  const partnerCounts = new Int32Array(m * m);
  const opponentCounts = new Int32Array(m * m);
  const coAppearanceCounts = new Int32Array(m * m);
  const lastRoundPartners = new Uint8Array(m * m);
  const lastRoundOpponents = new Uint8Array(m * m);
  const lastPartnerRound = new Int32Array(m * m);
  const lastOpponentRound = new Int32Array(m * m);
  const pastQuartetMasks: number[] = [];
  const pastQuartetRounds: number[] = [];
  const pastQuartetPlayers: number[] = [];
  const tripleCostTable = new Int32Array(
    mode === 'doubles' && m <= 30 ? m * m * m : 0,
  );
  const partnerCostTable = new Int32Array(m * m);
  const opponentCostTable = new Int32Array(m * m);
  const playerSelectDelta = new Int32Array(m);
  const scratchQuartet = new Int32Array(8);

  lastPartnerRound.fill(-1);
  lastOpponentRound.fill(-1);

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

  for (let rIdx = 0; rIdx < lockedRounds.length; rIdx += 1) {
    const round = lockedRounds[rIdx];

    if (round === undefined) {
      continue;
    }

    playedInRound.fill(0);
    restedInRound.fill(0);
    lastRoundPartners.fill(0);
    lastRoundOpponents.fill(0);

    for (const match of round.matches) {
      const teamAIds = match.teamA.playerIds;
      const teamBIds = match.teamB.playerIds;
      const matchActiveIndices: number[] = [];
      let matchMask = 0;

      for (const playerId of teamAIds) {
        const idx = playerIndexById.get(playerId);

        if (idx !== undefined) {
          playedInRound[idx] = 1;
          scheduledGames[idx] = (scheduledGames[idx] ?? 0) + 1;
          consecutiveSitOuts[idx] = 0;
          consecutivePlays[idx] = (consecutivePlays[idx] ?? 0) + 1;

          if (!matchActiveIndices.includes(idx)) {
            matchActiveIndices.push(idx);
          }

          if (m <= 30) {
            matchMask |= 1 << idx;
          }
        }
      }

      for (const playerId of teamBIds) {
        const idx = playerIndexById.get(playerId);

        if (idx !== undefined) {
          playedInRound[idx] = 1;
          scheduledGames[idx] = (scheduledGames[idx] ?? 0) + 1;
          consecutiveSitOuts[idx] = 0;
          consecutivePlays[idx] = (consecutivePlays[idx] ?? 0) + 1;

          if (!matchActiveIndices.includes(idx)) {
            matchActiveIndices.push(idx);
          }

          if (m <= 30) {
            matchMask |= 1 << idx;
          }
        }
      }

      if (teamAIds.length === 2) {
        const idx0 = playerIndexById.get(teamAIds[0]);
        const idx1 = playerIndexById.get(teamAIds[1]);

        if (idx0 !== undefined && idx1 !== undefined) {
          recordSymmetricPair(
            lastRoundPartners,
            partnerCounts,
            lastPartnerRound,
            m,
            idx0,
            idx1,
            rIdx,
          );
        }
      }

      if (teamBIds.length === 2) {
        const idx0 = playerIndexById.get(teamBIds[0]);
        const idx1 = playerIndexById.get(teamBIds[1]);

        if (idx0 !== undefined && idx1 !== undefined) {
          recordSymmetricPair(
            lastRoundPartners,
            partnerCounts,
            lastPartnerRound,
            m,
            idx0,
            idx1,
            rIdx,
          );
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
            recordSymmetricPair(
              lastRoundOpponents,
              opponentCounts,
              lastOpponentRound,
              m,
              idxA,
              idxB,
              rIdx,
            );
          }
        }
      }

      recordCoAppearances(coAppearanceCounts, m, matchActiveIndices);

      if (mode === 'doubles' && m <= 30 && matchActiveIndices.length >= 3) {
        pastQuartetMasks.push(matchMask);
        pastQuartetRounds.push(rIdx);
        pastQuartetPlayers.push(
          matchActiveIndices[0] ?? 0,
          matchActiveIndices[1] ?? 0,
          matchActiveIndices[2] ?? 0,
          matchActiveIndices[3] ?? -1,
        );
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

      consecutivePlays[i] = 0;

      if ((restedInRound[i] ?? 0) !== 0) {
        const nextSit = (consecutiveSitOuts[i] ?? 0) + 1;
        consecutiveSitOuts[i] = nextSit;

        if (nextSit >= 2) {
          multiSitOutCounts[i] = (multiSitOutCounts[i] ?? 0) + 1;
        }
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
    consecutivePlays,
    multiSitOutCounts,
    partnerCounts,
    opponentCounts,
    coAppearanceCounts,
    lastRoundPartners,
    lastRoundOpponents,
    lastPartnerRound,
    lastOpponentRound,
    pastQuartetMasks,
    pastQuartetRounds,
    pastQuartetPlayers,
    tripleCostTable,
    partnerCostTable,
    opponentCostTable,
    playerSelectDelta,
    scratchQuartet,
    mode,
    balanceTiers,
    overMaxSitOutEvents: 0,
    backToBackPartnerEvents: 0,
    backToBackSinglesOpponentEvents: 0,
    quartetSame4Events: 0,
    quartetSame3Events: 0,
    tierImbalanceSqSum: 0,
  };
}

function refreshRoundCostTables(
  history: DenseHistory,
  roundIndex: number,
  allowedSitOut: number,
  slotsNeeded: number,
  noiseScale = 0,
  rng?: () => number,
): void {
  const m = history.playerCount;
  const partnerCounts = history.partnerCounts;
  const opponentCounts = history.opponentCounts;
  const coAppearanceCounts = history.coAppearanceCounts;
  const lastRoundPartners = history.lastRoundPartners;
  const lastRoundOpponents = history.lastRoundOpponents;
  const lastPartnerRound = history.lastPartnerRound;
  const lastOpponentRound = history.lastOpponentRound;
  const partnerCostTable = history.partnerCostTable;
  const opponentCostTable = history.opponentCostTable;
  const tierScores = history.tierScores;
  const balanceTiers = history.balanceTiers;
  const isDoubles = history.mode === 'doubles';

  const naturalPlayCap =
    m > slotsNeeded
      ? Math.max(2, Math.ceil(slotsNeeded / (m - slotsNeeded)))
      : 999;

  for (let i = 0; i < m; i += 1) {
    const curSit = history.consecutiveSitOuts[i] ?? 0;
    const nextSit = curSit + 1;
    let restCost = 0;

    if (nextSit > allowedSitOut) {
      restCost += OVER_MAX_SIT_OUT_PENALTY * (nextSit - allowedSitOut);
    }

    if (nextSit >= 2) {
      restCost +=
        MULTI_SIT_OUT_BASE_PENALTY +
        MULTI_SIT_OUT_REPEAT_WEIGHT * (history.multiSitOutCounts[i] ?? 0);
    }

    if (curSit > 0) {
      restCost += CONSECUTIVE_SIT_OUT_BASE_WEIGHT * curSit;
    }

    const nextPlay = (history.consecutivePlays[i] ?? 0) + 1;
    const playCost =
      CONSECUTIVE_PLAY_FATIGUE_WEIGHT * Math.max(0, nextPlay - naturalPlayCap);

    history.playerSelectDelta[i] = playCost - restCost;
  }

  for (let a = 0; a < m; a += 1) {
    const rowOffset = a * m;
    const tierA = tierScores[a] ?? 2;

    for (let b = a + 1; b < m; b += 1) {
      const ab = rowOffset + b;
      const ba = b * m + a;
      const tierB = tierScores[b] ?? 2;

      if (isDoubles) {
        const coCost =
          CO_APPEARANCE_WEIGHT * (2 * (coAppearanceCounts[ab] ?? 0) + 1);

        const pCount = partnerCounts[ab] ?? 0;
        const lastPRound = lastPartnerRound[ab] ?? -1;
        const pRecency =
          lastPRound >= 0
            ? Math.trunc(
                PARTNER_RECENCY_WEIGHT / Math.max(1, roundIndex - lastPRound),
              )
            : 0;
        let pCost =
          ((lastRoundPartners[ab] ?? 0) !== 0
            ? BACK_TO_BACK_PARTNER_PENALTY
            : 0) +
          PARTNER_REPEAT_WEIGHT * (2 * pCount + 1) +
          pRecency +
          coCost;

        if (balanceTiers) {
          pCost += PARTNER_MISMATCH_WEIGHT * Math.abs(tierA - tierB);
        }

        partnerCostTable[ab] = pCost;
        partnerCostTable[ba] = pCost;

        const oCount = opponentCounts[ab] ?? 0;
        const lastORound = lastOpponentRound[ab] ?? -1;
        const oRecency =
          lastORound >= 0
            ? Math.trunc(
                OPPONENT_RECENCY_WEIGHT / Math.max(1, roundIndex - lastORound),
              )
            : 0;
        const jitter =
          noiseScale > 0 && rng !== undefined
            ? Math.trunc(rng() * noiseScale)
            : 0;
        const oCost =
          OPPONENT_REPEAT_WEIGHT * (2 * oCount + 1) +
          oRecency +
          coCost +
          jitter;

        opponentCostTable[ab] = oCost;
        opponentCostTable[ba] = oCost;
      } else {
        const oCount = opponentCounts[ab] ?? 0;
        const lastORound = lastOpponentRound[ab] ?? -1;
        const oRecency =
          lastORound >= 0
            ? Math.trunc(
                SINGLES_OPPONENT_RECENCY_WEIGHT /
                  Math.max(1, roundIndex - lastORound),
              )
            : 0;
        let oCost =
          (m >= 3 && (lastRoundOpponents[ab] ?? 0) !== 0
            ? SINGLES_BACK_TO_BACK_OPPONENT_PENALTY
            : 0) +
          SINGLES_OPPONENT_REPEAT_WEIGHT * (2 * oCount + 1) +
          oRecency;

        if (balanceTiers) {
          oCost += computeTeamBalancePenalty(Math.abs(tierA - tierB));
        }

        opponentCostTable[ab] = oCost;
        opponentCostTable[ba] = oCost;
      }
    }
  }

  if (isDoubles && history.tripleCostTable.length > 0) {
    const tc = history.tripleCostTable;
    const pastRounds = history.pastQuartetRounds;
    const pastPlayers = history.pastQuartetPlayers;
    const m2 = m * m;

    tc.fill(0);

    for (let q = 0; q < pastRounds.length; q += 1) {
      const gap = Math.max(1, roundIndex - (pastRounds[q] ?? 0));
      const w3 =
        TRIPLE_OVERLAP_BASE_PENALTY +
        Math.trunc(TRIPLE_OVERLAP_RECENCY_WEIGHT / gap);
      const base = q * 4;
      const u0 = pastPlayers[base] ?? 0;
      const u1 = pastPlayers[base + 1] ?? 0;
      const u2 = pastPlayers[base + 2] ?? 0;
      const u3 = pastPlayers[base + 3] ?? -1;

      addSymmetricTripleCost(tc, m, m2, u0, u1, u2, w3);

      if (u3 >= 0) {
        addSymmetricTripleCost(tc, m, m2, u0, u1, u3, w3);
        addSymmetricTripleCost(tc, m, m2, u0, u2, u3, w3);
        addSymmetricTripleCost(tc, m, m2, u1, u2, u3, w3);
      }
    }
  }
}

function composeDoublesPairingCost(
  partnerCostA: number,
  partnerCostB: number,
  oppCost0: number,
  oppCost1: number,
  oppCost2: number,
  oppCost3: number,
  balanceTiers: boolean,
  tierDiff: number,
): number {
  const baseCost =
    partnerCostA + partnerCostB + oppCost0 + oppCost1 + oppCost2 + oppCost3;

  return balanceTiers
    ? baseCost + computeTeamBalancePenalty(tierDiff)
    : baseCost;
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
  let tierDiff = 0;

  if (history.balanceTiers) {
    const tierScores = history.tierScores;
    const sumA = (tierScores[a0] ?? 2) + (tierScores[a1] ?? 2);
    const sumB = (tierScores[b0] ?? 2) + (tierScores[b1] ?? 2);
    tierDiff = Math.abs(sumA - sumB);
  }

  return composeDoublesPairingCost(
    partnerCost[a0 * m + a1] ?? 0,
    partnerCost[b0 * m + b1] ?? 0,
    opponentCost[a0 * m + b0] ?? 0,
    opponentCost[a0 * m + b1] ?? 0,
    opponentCost[a1 * m + b0] ?? 0,
    opponentCost[a1 * m + b1] ?? 0,
    history.balanceTiers,
    tierDiff,
  );
}

function evaluateDoublesQuartet(
  p0: number,
  p1: number,
  p2: number,
  p3: number,
  history: DenseHistory,
  rng?: () => number,
  outSlots?: Int32Array,
  outOffset = 0,
): number {
  const m = history.playerCount;
  const partnerCost = history.partnerCostTable;
  const opponentCost = history.opponentCostTable;
  const balanceTiers = history.balanceTiers;
  const i01 = p0 * m + p1;
  const i02 = p0 * m + p2;
  const i03 = p0 * m + p3;
  const i12 = p1 * m + p2;
  const i13 = p1 * m + p3;
  const i23 = p2 * m + p3;

  const o01 = opponentCost[i01] ?? 0;
  const o02 = opponentCost[i02] ?? 0;
  const o03 = opponentCost[i03] ?? 0;
  const o12 = opponentCost[i12] ?? 0;
  const o13 = opponentCost[i13] ?? 0;
  const o23 = opponentCost[i23] ?? 0;

  let d0 = 0;
  let d1 = 0;
  let d2 = 0;

  if (balanceTiers) {
    const ts = history.tierScores;
    const t0 = ts[p0] ?? 2;
    const t1 = ts[p1] ?? 2;
    const t2 = ts[p2] ?? 2;
    const t3 = ts[p3] ?? 2;
    d0 = Math.abs(t0 + t1 - t2 - t3);
    d1 = Math.abs(t0 + t2 - t1 - t3);
    d2 = Math.abs(t0 + t3 - t1 - t2);
  }

  const c0 = composeDoublesPairingCost(
    partnerCost[i01] ?? 0,
    partnerCost[i23] ?? 0,
    o02,
    o03,
    o12,
    o13,
    balanceTiers,
    d0,
  );
  const c1 = composeDoublesPairingCost(
    partnerCost[i02] ?? 0,
    partnerCost[i13] ?? 0,
    o01,
    o03,
    o12,
    o23,
    balanceTiers,
    d1,
  );
  const c2 = composeDoublesPairingCost(
    partnerCost[i03] ?? 0,
    partnerCost[i12] ?? 0,
    o01,
    o02,
    o13,
    o23,
    balanceTiers,
    d2,
  );

  let bestCost = c0;
  let a1 = p1;
  let b0 = p2;
  let b1 = p3;

  if (rng !== undefined) {
    const j0 = c0 + rng();
    const j1 = c1 + rng();
    const j2 = c2 + rng();

    if (j1 < j0 && j1 <= j2) {
      bestCost = c1;
      a1 = p2;
      b0 = p1;
      b1 = p3;
    } else if (j2 < j0 && j2 < j1) {
      bestCost = c2;
      a1 = p3;
      b0 = p1;
      b1 = p2;
    }
  } else if (c1 < c0 && c1 <= c2) {
    bestCost = c1;
    a1 = p2;
    b0 = p1;
    b1 = p3;
  } else if (c2 < c0 && c2 < c1) {
    bestCost = c2;
    a1 = p3;
    b0 = p1;
    b1 = p2;
  }

  if (outSlots !== undefined) {
    outSlots[outOffset] = p0;
    outSlots[outOffset + 1] = a1;
    outSlots[outOffset + 2] = b0;
    outSlots[outOffset + 3] = b1;
  }

  const tc = history.tripleCostTable;

  if (tc.length === 0) {
    return bestCost;
  }

  const m2 = m * m;
  const p0m2 = p0 * m2;

  return (
    bestCost +
    (tc[p0m2 + i12] ?? 0) +
    (tc[p0m2 + i13] ?? 0) +
    (tc[p0m2 + i23] ?? 0) +
    (tc[p1 * m2 + i23] ?? 0)
  );
}

function bestDoublesOptionCost(
  p0: number,
  p1: number,
  p2: number,
  p3: number,
  history: DenseHistory,
): number {
  return evaluateDoublesQuartet(p0, p1, p2, p3, history);
}

function buildBestDoublesCandidate(
  p0: number,
  p1: number,
  p2: number,
  p3: number,
  history: DenseHistory,
  rng: () => number,
): PairIndexMatch {
  const scratch = history.scratchQuartet;
  evaluateDoublesQuartet(p0, p1, p2, p3, history, rng, scratch, 0);

  return {
    teamA: [scratch[0] ?? 0, scratch[1] ?? 0],
    teamB: [scratch[2] ?? 0, scratch[3] ?? 0],
  };
}

function scoreSinglesMatchCost(
  a: number,
  b: number,
  history: DenseHistory,
): number {
  return history.opponentCostTable[a * history.playerCount + b] ?? 0;
}

function solveTwoCourtsDoublesWithCost(
  selectedIndices: ArrayLike<number>,
  history: DenseHistory,
  rng: () => number,
): { readonly matches: PairIndexMatch[]; readonly totalCost: number } {
  const p0 = selectedIndices[0];

  if (p0 === undefined || selectedIndices.length !== 8) {
    return { matches: [], totalCost: Infinity };
  }

  let bestTotalCost = Infinity;
  let bestScoreWithJitter = Infinity;
  let bestA0 = 0;
  let bestA1 = 0;
  let bestA2 = 0;
  let bestA3 = 0;
  let bestB0 = 0;
  let bestB1 = 0;
  let bestB2 = 0;
  let bestB3 = 0;
  const scratch = history.scratchQuartet;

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

        const bestCostA = evaluateDoublesQuartet(
          p0,
          pi,
          pj,
          pk,
          history,
          rng,
          scratch,
          0,
        );
        const bestCostB = evaluateDoublesQuartet(
          r0,
          r1,
          r2,
          r3,
          history,
          rng,
          scratch,
          4,
        );
        const totalCost = bestCostA + bestCostB;
        const scoreWithJitter = totalCost + rng();

        if (scoreWithJitter < bestScoreWithJitter) {
          bestScoreWithJitter = scoreWithJitter;
          bestTotalCost = totalCost;
          bestA0 = scratch[0] ?? 0;
          bestA1 = scratch[1] ?? 0;
          bestA2 = scratch[2] ?? 0;
          bestA3 = scratch[3] ?? 0;
          bestB0 = scratch[4] ?? 0;
          bestB1 = scratch[5] ?? 0;
          bestB2 = scratch[6] ?? 0;
          bestB3 = scratch[7] ?? 0;
        }
      }
    }
  }

  return {
    totalCost: bestTotalCost,
    matches: [
      { teamA: [bestA0, bestA1], teamB: [bestA2, bestA3] },
      { teamA: [bestB0, bestB1], teamB: [bestB2, bestB3] },
    ],
  };
}

function solveTwoCourtsSinglesWithCost(
  selectedIndices: ArrayLike<number>,
  history: DenseHistory,
  rng: () => number,
): { readonly matches: PairIndexMatch[]; readonly totalCost: number } {
  if (selectedIndices.length !== 4) {
    return { matches: [], totalCost: Infinity };
  }

  const p0 = selectedIndices[0];
  const p1 = selectedIndices[1];
  const p2 = selectedIndices[2];
  const p3 = selectedIndices[3];

  if (
    p0 === undefined ||
    p1 === undefined ||
    p2 === undefined ||
    p3 === undefined
  ) {
    return { matches: [], totalCost: Infinity };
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

  const j0 = c0 + rng();
  const j1 = c1 + rng();
  const j2 = c2 + rng();

  if (j0 <= j1 && j0 <= j2) {
    return {
      totalCost: c0,
      matches: [
        { teamA: [p0], teamB: [p1] },
        { teamA: [p2], teamB: [p3] },
      ],
    };
  }

  if (j1 <= j2) {
    return {
      totalCost: c1,
      matches: [
        { teamA: [p0], teamB: [p2] },
        { teamA: [p1], teamB: [p3] },
      ],
    };
  }

  return {
    totalCost: c2,
    matches: [
      { teamA: [p0], teamB: [p3] },
      { teamA: [p1], teamB: [p2] },
    ],
  };
}

function solveSmallCourtMatchesWithCost(
  selected: ArrayLike<number>,
  courtCount: 1 | 2,
  history: DenseHistory,
  rng: () => number,
): { readonly matches: PairIndexMatch[]; readonly totalCost: number } {
  if (history.mode === 'singles') {
    if (courtCount === 1) {
      const p0 = selected[0];
      const p1 = selected[1];

      if (p0 === undefined || p1 === undefined || selected.length !== 2) {
        return { matches: [], totalCost: Infinity };
      }

      return {
        totalCost: scoreSinglesMatchCost(p0, p1, history),
        matches: [{ teamA: [p0], teamB: [p1] }],
      };
    }

    return solveTwoCourtsSinglesWithCost(selected, history, rng);
  }

  if (courtCount === 1) {
    const p0 = selected[0];
    const p1 = selected[1];
    const p2 = selected[2];
    const p3 = selected[3];

    if (
      p0 === undefined ||
      p1 === undefined ||
      p2 === undefined ||
      p3 === undefined ||
      selected.length !== 4
    ) {
      return { matches: [], totalCost: Infinity };
    }

    const scratch = history.scratchQuartet;
    const totalCost = evaluateDoublesQuartet(
      p0,
      p1,
      p2,
      p3,
      history,
      rng,
      scratch,
      0,
    );

    return {
      totalCost,
      matches: [
        {
          teamA: [scratch[0] ?? 0, scratch[1] ?? 0],
          teamB: [scratch[2] ?? 0, scratch[3] ?? 0],
        },
      ],
    };
  }

  return solveTwoCourtsDoublesWithCost(selected, history, rng);
}

function partitionRoundCandidates(
  history: DenseHistory,
  slotsNeeded: number,
): RoundCandidatesPartition {
  const m = history.playerCount;
  const effBuckets = new Map<number, number[]>();

  for (let i = 0; i < m; i += 1) {
    const eff = (history.scheduledGames[i] ?? 0) + (history.offsets[i] ?? 0);
    const bucket = effBuckets.get(eff);

    if (bucket !== undefined) {
      bucket.push(i);
    } else {
      effBuckets.set(eff, [i]);
    }
  }

  const sortedEffs = Array.from(effBuckets.keys()).sort((a, b) => a - b);
  const mandatory: number[] = [];
  let boundaryPool: number[] = [];
  let boundaryNeed = 0;

  for (const eff of sortedEffs) {
    const bucket = effBuckets.get(eff) ?? [];

    if (mandatory.length + bucket.length <= slotsNeeded) {
      for (const idx of bucket) {
        mandatory.push(idx);
      }

      if (mandatory.length === slotsNeeded) {
        break;
      }
    } else {
      boundaryPool = bucket;
      boundaryNeed = slotsNeeded - mandatory.length;
      break;
    }
  }

  return { mandatory, boundaryPool, boundaryNeed };
}

function solveJointExactSubsets(
  partition: RoundCandidatesPartition,
  courtCount: 1 | 2,
  history: DenseHistory,
  rng: () => number,
): PairIndexMatch[] {
  const { mandatory, boundaryPool, boundaryNeed } = partition;
  const shuffledBoundary = shuffleWithRng(boundaryPool, rng);
  const perCourt = playersPerCourt(history.mode);
  const slotsNeeded = courtCount * perCourt;
  const working = new Int32Array(slotsNeeded);

  for (let i = 0; i < mandatory.length; i += 1) {
    working[i] = mandatory[i] ?? 0;
  }

  let mandatorySelectSum = 0;

  for (const idx of mandatory) {
    mandatorySelectSum += history.playerSelectDelta[idx] ?? 0;
  }

  let bestScore = Infinity;
  let bestMatches: PairIndexMatch[] = [];

  const chosen = new Int32Array(boundaryNeed);

  const evaluateCombination = (boundarySelectSum: number): void => {
    for (let i = 0; i < boundaryNeed; i += 1) {
      working[mandatory.length + i] = chosen[i] ?? 0;
    }

    const totalSelect = mandatorySelectSum + boundarySelectSum;
    const solved = solveSmallCourtMatchesWithCost(
      working,
      courtCount,
      history,
      rng,
    );
    const score = solved.totalCost + totalSelect + rng();

    if (score < bestScore) {
      bestScore = score;
      bestMatches = solved.matches;
    }
  };

  const recurse = (
    startIdx: number,
    depth: number,
    selectSumAcc: number,
  ): void => {
    if (depth === boundaryNeed) {
      evaluateCombination(selectSumAcc);

      return;
    }

    const limit = shuffledBoundary.length - (boundaryNeed - depth);

    for (let i = startIdx; i <= limit; i += 1) {
      const pIdx = shuffledBoundary[i] ?? 0;
      chosen[depth] = pIdx;
      recurse(
        i + 1,
        depth + 1,
        selectSumAcc + (history.playerSelectDelta[pIdx] ?? 0),
      );
    }
  };

  recurse(0, 0, 0);

  return bestMatches;
}

function solveJointLocalSearch(
  partition: RoundCandidatesPartition,
  courtCount: number,
  history: DenseHistory,
  rng: () => number,
): PairIndexMatch[] {
  const { mandatory, boundaryPool, boundaryNeed } = partition;
  const isDoubles = history.mode === 'doubles';
  const perCourt = playersPerCourt(history.mode);
  const slotsNeeded = courtCount * perCourt;
  const m = history.playerCount;
  const isMandatory = new Uint8Array(m);

  for (const idx of mandatory) {
    isMandatory[idx] = 1;
  }

  const benchLength = Math.max(0, boundaryPool.length - boundaryNeed);
  const restarts =
    courtCount >= 4 ? 2 : courtCount === 3 || benchLength > 0 ? 3 : 1;
  const maxPasses = courtCount >= 4 ? 6 : 10;
  const groups = new Int32Array(slotsNeeded);
  const bench = new Int32Array(benchLength);
  const courtCosts = new Int32Array(courtCount);
  const bestGroups = new Int32Array(slotsNeeded);
  let globalBestScore = Infinity;

  const evalGroupCost = (
    g0: number,
    g1: number,
    g2: number,
    g3: number,
  ): number =>
    isDoubles
      ? bestDoublesOptionCost(g0, g1, g2, g3, history)
      : scoreSinglesMatchCost(g0, g1, history);

  for (let attempt = 0; attempt < restarts; attempt += 1) {
    let selectedList: number[];

    if (boundaryNeed > 0) {
      const scoredBoundary = boundaryPool.map((idx) => ({
        idx,
        key:
          attempt === 0
            ? (history.playerSelectDelta[idx] ?? 0) + rng() * 0.5
            : (history.playerSelectDelta[idx] ?? 0) + rng() * 120,
      }));
      scoredBoundary.sort((a, b) => a.key - b.key);

      selectedList = [...mandatory];

      for (let i = 0; i < boundaryNeed; i += 1) {
        selectedList.push(scoredBoundary[i]?.idx ?? 0);
      }

      for (let i = 0; i < benchLength; i += 1) {
        bench[i] = scoredBoundary[boundaryNeed + i]?.idx ?? 0;
      }
    } else {
      selectedList = [...mandatory];
    }

    const shuffled = shuffleWithRng(selectedList, rng);
    let selectionCost = 0;

    for (let i = 0; i < slotsNeeded; i += 1) {
      const pIdx = shuffled[i] ?? 0;
      groups[i] = pIdx;
      selectionCost += history.playerSelectDelta[pIdx] ?? 0;
    }

    for (let c = 0; c < courtCount; c += 1) {
      const base = c * perCourt;
      courtCosts[c] = evalGroupCost(
        groups[base] ?? 0,
        groups[base + 1] ?? 0,
        isDoubles ? (groups[base + 2] ?? 0) : 0,
        isDoubles ? (groups[base + 3] ?? 0) : 0,
      );
    }

    for (let pass = 0; pass < maxPasses; pass += 1) {
      let improved = false;

      if (benchLength > 0) {
        for (let c = 0; c < courtCount; c += 1) {
          const base = c * perCourt;

          for (let i1 = 0; i1 < perCourt; i1 += 1) {
            const pos = base + i1;
            const pCourt = groups[pos] ?? 0;

            if ((isMandatory[pCourt] ?? 0) !== 0) {
              continue;
            }

            const a0 = groups[base] ?? 0;
            const a1 = groups[base + 1] ?? 0;
            const a2 = isDoubles ? (groups[base + 2] ?? 0) : 0;
            const a3 = isDoubles ? (groups[base + 3] ?? 0) : 0;
            const costC = courtCosts[c] ?? 0;
            const courtSelectCost = history.playerSelectDelta[pCourt] ?? 0;

            for (let bIdx = 0; bIdx < benchLength; bIdx += 1) {
              const pBench = bench[bIdx] ?? 0;
              const nextCost = evalGroupCost(
                i1 === 0 ? pBench : a0,
                i1 === 1 ? pBench : a1,
                i1 === 2 ? pBench : a2,
                i1 === 3 ? pBench : a3,
              );
              const delta =
                nextCost -
                costC +
                ((history.playerSelectDelta[pBench] ?? 0) - courtSelectCost);

              if (delta < 0) {
                groups[pos] = pBench;
                bench[bIdx] = pCourt;
                courtCosts[c] = nextCost;
                selectionCost +=
                  (history.playerSelectDelta[pBench] ?? 0) - courtSelectCost;
                improved = true;
                break;
              }
            }
          }
        }
      }

      for (let c1 = 0; c1 < courtCount; c1 += 1) {
        const base1 = c1 * perCourt;

        for (let c2 = c1 + 1; c2 < courtCount; c2 += 1) {
          const base2 = c2 * perCourt;

          for (let i1 = 0; i1 < perCourt; i1 += 1) {
            const a0 = groups[base1] ?? 0;
            const a1 = groups[base1 + 1] ?? 0;
            const a2 = isDoubles ? (groups[base1 + 2] ?? 0) : 0;
            const a3 = isDoubles ? (groups[base1 + 3] ?? 0) : 0;
            const b0 = groups[base2] ?? 0;
            const b1 = groups[base2 + 1] ?? 0;
            const b2 = isDoubles ? (groups[base2 + 2] ?? 0) : 0;
            const b3 = isDoubles ? (groups[base2 + 3] ?? 0) : 0;
            const pairCost = (courtCosts[c1] ?? 0) + (courtCosts[c2] ?? 0);
            const p1 = i1 === 0 ? a0 : i1 === 1 ? a1 : i1 === 2 ? a2 : a3;

            for (let i2 = 0; i2 < perCourt; i2 += 1) {
              const p2 = i2 === 0 ? b0 : i2 === 1 ? b1 : i2 === 2 ? b2 : b3;
              const nextCost1 = evalGroupCost(
                i1 === 0 ? p2 : a0,
                i1 === 1 ? p2 : a1,
                i1 === 2 ? p2 : a2,
                i1 === 3 ? p2 : a3,
              );
              const nextCost2 = evalGroupCost(
                i2 === 0 ? p1 : b0,
                i2 === 1 ? p1 : b1,
                i2 === 2 ? p1 : b2,
                i2 === 3 ? p1 : b3,
              );
              const delta = nextCost1 + nextCost2 - pairCost;

              if (delta < 0) {
                groups[base1 + i1] = p2;
                groups[base2 + i2] = p1;
                courtCosts[c1] = nextCost1;
                courtCosts[c2] = nextCost2;
                improved = true;
                break;
              }
            }
          }
        }
      }

      if (!improved) {
        break;
      }
    }

    let totalCost = selectionCost;

    for (let c = 0; c < courtCount; c += 1) {
      totalCost += courtCosts[c] ?? 0;
    }

    const totalWithJitter = totalCost + rng();

    if (totalWithJitter < globalBestScore) {
      globalBestScore = totalWithJitter;
      bestGroups.set(groups);
    }
  }

  const result: PairIndexMatch[] = [];

  for (let c = 0; c < courtCount; c += 1) {
    const base = c * perCourt;

    if (isDoubles) {
      result.push(
        buildBestDoublesCandidate(
          bestGroups[base] ?? 0,
          bestGroups[base + 1] ?? 0,
          bestGroups[base + 2] ?? 0,
          bestGroups[base + 3] ?? 0,
          history,
          rng,
        ),
      );
    } else {
      result.push({
        teamA: [bestGroups[base] ?? 0],
        teamB: [bestGroups[base + 1] ?? 0],
      });
    }
  }

  return result;
}

function solveRoundJointly(
  partition: RoundCandidatesPartition,
  courtCount: number,
  history: DenseHistory,
  rng: () => number,
): PairIndexMatch[] {
  const { mandatory, boundaryPool, boundaryNeed } = partition;
  const perCourt = playersPerCourt(history.mode);

  if (boundaryNeed === 0) {
    const selected = shuffleWithRng(mandatory, rng);

    if (
      (courtCount === 1 || courtCount === 2) &&
      selected.length === courtCount * perCourt
    ) {
      return solveSmallCourtMatchesWithCost(selected, courtCount, history, rng)
        .matches;
    }

    return solveJointLocalSearch(partition, courtCount, history, rng);
  }

  const exactCap =
    courtCount === 1
      ? MAX_EXACT_SUBSETS_SINGLE_COURT
      : history.mode === 'doubles'
        ? MAX_EXACT_SUBSETS_TWO_COURT_DOUBLES
        : MAX_EXACT_SUBSETS_TWO_COURT_SINGLES;

  if (
    (courtCount === 1 || courtCount === 2) &&
    binomialBounded(boundaryPool.length, boundaryNeed, exactCap) <= exactCap
  ) {
    return solveJointExactSubsets(partition, courtCount, history, rng);
  }

  return solveJointLocalSearch(partition, courtCount, history, rng);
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
  allowedSitOut: number,
  trackAuditEvents: boolean,
): Round {
  const m = history.playerCount;
  const played = new Uint8Array(m);
  const matches: CourtMatch[] = [];

  if (trackAuditEvents) {
    for (let i = 0; i < effectiveCourts.length; i += 1) {
      const cand = candidates[i];

      if (cand === undefined) {
        continue;
      }

      if (cand.teamA.length === 2) {
        const a0 = cand.teamA[0];
        const a1 = cand.teamA[1];

        if (
          a0 !== undefined &&
          a1 !== undefined &&
          (history.lastRoundPartners[a0 * m + a1] ?? 0) !== 0
        ) {
          history.backToBackPartnerEvents += 1;
        }
      }

      if (cand.teamB.length === 2) {
        const b0 = cand.teamB[0];
        const b1 = cand.teamB[1];

        if (
          b0 !== undefined &&
          b1 !== undefined &&
          (history.lastRoundPartners[b0 * m + b1] ?? 0) !== 0
        ) {
          history.backToBackPartnerEvents += 1;
        }
      }

      if (
        history.mode === 'singles' &&
        m >= 3 &&
        cand.teamA.length === 1 &&
        cand.teamB.length === 1
      ) {
        const a0 = cand.teamA[0];
        const b0 = cand.teamB[0];

        if (
          a0 !== undefined &&
          b0 !== undefined &&
          (history.lastRoundOpponents[a0 * m + b0] ?? 0) !== 0
        ) {
          history.backToBackSinglesOpponentEvents += 1;
        }
      }

      if (
        history.mode === 'doubles' &&
        m <= 30 &&
        cand.teamA.length === 2 &&
        cand.teamB.length === 2
      ) {
        const a0 = cand.teamA[0] ?? 0;
        const a1 = cand.teamA[1] ?? 0;
        const b0 = cand.teamB[0] ?? 0;
        const b1 = cand.teamB[1] ?? 0;
        const candMask = (1 << a0) | (1 << a1) | (1 << b0) | (1 << b1);

        for (const pastMask of history.pastQuartetMasks) {
          const overlap = popcount32(candMask & pastMask);

          if (overlap === 4) {
            history.quartetSame4Events += 1;
          } else if (overlap === 3) {
            history.quartetSame3Events += 1;
          }
        }
      }

      if (history.balanceTiers) {
        let sumA = 0;
        let sumB = 0;

        for (const idx of cand.teamA) {
          sumA += history.tierScores[idx] ?? 2;
        }

        for (const idx of cand.teamB) {
          sumB += history.tierScores[idx] ?? 2;
        }

        const diff = sumA - sumB;
        history.tierImbalanceSqSum += diff * diff;
      }
    }
  }

  history.lastRoundPartners.fill(0);
  history.lastRoundOpponents.fill(0);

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

    const matchIndices: number[] = [];

    for (const idx of cand.teamA) {
      played[idx] = 1;
      history.scheduledGames[idx] = (history.scheduledGames[idx] ?? 0) + 1;
      history.consecutiveSitOuts[idx] = 0;
      history.consecutivePlays[idx] = (history.consecutivePlays[idx] ?? 0) + 1;
      matchIndices.push(idx);
    }

    for (const idx of cand.teamB) {
      played[idx] = 1;
      history.scheduledGames[idx] = (history.scheduledGames[idx] ?? 0) + 1;
      history.consecutiveSitOuts[idx] = 0;
      history.consecutivePlays[idx] = (history.consecutivePlays[idx] ?? 0) + 1;
      matchIndices.push(idx);
    }

    if (cand.teamA.length === 2) {
      const a0 = cand.teamA[0];
      const a1 = cand.teamA[1];

      if (a0 !== undefined && a1 !== undefined) {
        recordSymmetricPair(
          history.lastRoundPartners,
          history.partnerCounts,
          history.lastPartnerRound,
          m,
          a0,
          a1,
          roundIndex,
        );
      }
    }

    if (cand.teamB.length === 2) {
      const b0 = cand.teamB[0];
      const b1 = cand.teamB[1];

      if (b0 !== undefined && b1 !== undefined) {
        recordSymmetricPair(
          history.lastRoundPartners,
          history.partnerCounts,
          history.lastPartnerRound,
          m,
          b0,
          b1,
          roundIndex,
        );
      }
    }

    for (const idxA of cand.teamA) {
      for (const idxB of cand.teamB) {
        recordSymmetricPair(
          history.lastRoundOpponents,
          history.opponentCounts,
          history.lastOpponentRound,
          m,
          idxA,
          idxB,
          roundIndex,
        );
      }
    }

    recordCoAppearances(history.coAppearanceCounts, m, matchIndices);

    if (
      history.mode === 'doubles' &&
      m <= 30 &&
      cand.teamA.length === 2 &&
      cand.teamB.length === 2
    ) {
      const a0 = cand.teamA[0] ?? 0;
      const a1 = cand.teamA[1] ?? 0;
      const b0 = cand.teamB[0] ?? 0;
      const b1 = cand.teamB[1] ?? 0;
      const quartetMask = (1 << a0) | (1 << a1) | (1 << b0) | (1 << b1);

      if (popcount32(quartetMask) >= 3) {
        history.pastQuartetMasks.push(quartetMask);
        history.pastQuartetRounds.push(roundIndex);
        history.pastQuartetPlayers.push(a0, a1, b0, b1);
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

      history.consecutivePlays[i] = 0;
      const nextSit = (history.consecutiveSitOuts[i] ?? 0) + 1;
      history.consecutiveSitOuts[i] = nextSit;

      if (nextSit >= 2) {
        history.multiSitOutCounts[i] = (history.multiSitOutCounts[i] ?? 0) + 1;
      }

      if (trackAuditEvents && nextSit > allowedSitOut) {
        history.overMaxSitOutEvents += 1;
      }
    }
  }

  return {
    roundIndex,
    matches,
    restingPlayerIds,
  };
}

function evaluateRolloutQuality(history: DenseHistory): number {
  const m = history.playerCount;
  const isDoubles = history.mode === 'doubles';

  let uncoveredPartnerPairs = 0;
  let partnerSqSum = 0;
  let uncoveredOpponentPairs = 0;
  let opponentSqSum = 0;
  let coAppearanceSqSum = 0;

  for (let a = 0; a < m; a += 1) {
    const row = a * m;

    for (let b = a + 1; b < m; b += 1) {
      const ab = row + b;

      if (isDoubles) {
        const pCount = history.partnerCounts[ab] ?? 0;

        if (pCount === 0) {
          uncoveredPartnerPairs += 1;
        }

        partnerSqSum += pCount * pCount;
      }

      const oCount = history.opponentCounts[ab] ?? 0;

      if (oCount === 0) {
        uncoveredOpponentPairs += 1;
      }

      opponentSqSum += oCount * oCount;

      const coCount = history.coAppearanceCounts[ab] ?? 0;
      coAppearanceSqSum += coCount * coCount;
    }
  }

  let multiSitOutSqSum = 0;

  for (let i = 0; i < m; i += 1) {
    const count = history.multiSitOutCounts[i] ?? 0;
    multiSitOutSqSum += count * count;
  }

  return (
    history.overMaxSitOutEvents * 1e11 +
    history.backToBackPartnerEvents * 1e9 +
    history.backToBackSinglesOpponentEvents * 1e8 +
    uncoveredPartnerPairs * 1e6 +
    partnerSqSum * 5_000 +
    uncoveredOpponentPairs * 1e4 +
    history.quartetSame4Events * 3_000 +
    history.quartetSame3Events * 600 +
    opponentSqSum * 150 +
    coAppearanceSqSum * 25 +
    multiSitOutSqSum * 80 +
    (history.balanceTiers ? history.tierImbalanceSqSum * 25_000 : 0)
  );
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
