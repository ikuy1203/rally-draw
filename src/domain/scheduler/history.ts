import type {
  CourtId,
  CourtMatch,
  MatchMode,
  Player,
  Round,
  SkillTier,
  Team,
} from '../types';
import {
  computeTeamBalancePenalty,
  PARTNER_MISMATCH_WEIGHT,
} from './matchScoring';
import type {
  DenseHistory,
  PairIndexMatch,
  RoundCandidatesPartition,
} from './types';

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

export function sortCanonicalPlayers(players: readonly Player[]): Player[] {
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

export function initDenseHistory(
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

export function refreshRoundCostTables(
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

export function partitionRoundCandidates(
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

export function buildCourtMatchesAndCommitHistory(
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

export function evaluateRolloutQuality(history: DenseHistory): number {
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
