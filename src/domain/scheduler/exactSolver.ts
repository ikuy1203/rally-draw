import { playersPerCourt } from '../invariants';
import { shuffleWithRng } from '../prng';
import { evaluateDoublesQuartet, scoreSinglesMatchCost } from './matchScoring';
import type {
  DenseHistory,
  PairIndexMatch,
  RoundCandidatesPartition,
} from './types';

export const MAX_EXACT_SUBSETS_SINGLE_COURT = 1_500;
export const MAX_EXACT_SUBSETS_TWO_COURT_DOUBLES = 60;
export const MAX_EXACT_SUBSETS_TWO_COURT_SINGLES = 300;

export function binomialBounded(n: number, k: number, cap: number): number {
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

export function solveSmallCourtMatchesWithCost(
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

export function solveJointExactSubsets(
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

export function buildFourPlayerDoublesExactMatches(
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
