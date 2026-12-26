import { playersPerCourt } from '../invariants';
import { shuffleWithRng } from '../prng';
import {
  binomialBounded,
  MAX_EXACT_SUBSETS_SINGLE_COURT,
  MAX_EXACT_SUBSETS_TWO_COURT_DOUBLES,
  MAX_EXACT_SUBSETS_TWO_COURT_SINGLES,
  solveJointExactSubsets,
  solveSmallCourtMatchesWithCost,
} from './exactSolver';
import {
  bestDoublesOptionCost,
  buildBestDoublesCandidate,
  scoreSinglesMatchCost,
} from './matchScoring';
import type {
  DenseHistory,
  PairIndexMatch,
  RoundCandidatesPartition,
} from './types';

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

export function solveRoundJointly(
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
