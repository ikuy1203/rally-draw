import type { DenseHistory, PairIndexMatch } from './types';

const TEAM_BALANCE_LINEAR_WEIGHT = 160;
const TEAM_BALANCE_QUAD_WEIGHT = 120;
// Penalize >= 3 tier-point gaps (e.g., A+A vs C+C) above partner-repeat and
// quartet-novelty weights while keeping sit-out and back-to-back constraints higher priority.
const TEAM_BALANCE_BLOWOUT_WEIGHT = 3_000;
export const PARTNER_MISMATCH_WEIGHT = 15;

export function computeTeamBalancePenalty(diff: number): number {
  const excessDiff = Math.max(0, diff - 2);

  return (
    diff * (TEAM_BALANCE_LINEAR_WEIGHT + TEAM_BALANCE_QUAD_WEIGHT * diff) +
    excessDiff * excessDiff * TEAM_BALANCE_BLOWOUT_WEIGHT
  );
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

export function scoreDoublesMatchCost(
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

export function evaluateDoublesQuartet(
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

export function bestDoublesOptionCost(
  p0: number,
  p1: number,
  p2: number,
  p3: number,
  history: DenseHistory,
): number {
  return evaluateDoublesQuartet(p0, p1, p2, p3, history);
}

export function buildBestDoublesCandidate(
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

export function scoreSinglesMatchCost(
  a: number,
  b: number,
  history: DenseHistory,
): number {
  return history.opponentCostTable[a * history.playerCount + b] ?? 0;
}
