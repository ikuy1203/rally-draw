import { describe, expect, it } from 'vitest';
import {
  ALL_COURT_IDS,
  type CourtId,
  evaluateFairness,
  generateSchedule,
  getEffectiveCourts,
  getMaxPlayableCourts,
  type MatchMode,
  type Player,
  regenerateRemainingRounds,
  type Round,
  type SessionConfig,
} from '@/domain';

function makePlayers(
  count: number,
  options?: {
    readonly tierFn?: (index: number) => 'A' | 'B' | 'C';
    readonly inactiveIndices?: readonly number[];
  },
): Player[] {
  const inactiveSet = new Set(options?.inactiveIndices ?? []);

  return Array.from({ length: count }, (_, idx) => ({
    id: `p${idx + 1}`,
    number: idx + 1,
    name: `メンバー ${idx + 1}`,
    tier: options?.tierFn ? options.tierFn(idx) : 'B',
    active: !inactiveSet.has(idx),
  }));
}

// Scales the sweep horizon with roster-to-court ratio so every active player
// plays multiple games while keeping the full N×C matrix fast.
function pickMatrixRoundHorizon(
  activeCount: number,
  courtCount: number,
  mode: MatchMode,
): number {
  const playableCourts = Math.max(
    1,
    Math.min(courtCount, getMaxPlayableCourts(activeCount, mode)),
  );
  const playersPerCourt = mode === 'doubles' ? 4 : 2;
  const roundsForSixGamesEach = Math.ceil(
    (activeCount * 6) / (playableCourts * playersPerCourt),
  );

  return Math.max(4, Math.min(20, roundsForSixGamesEach));
}

function makeConfig(overrides?: Partial<SessionConfig>): SessionConfig {
  return {
    mode: 'doubles',
    courtIds: ['C1', 'C2'],
    targetRounds: 10,
    timerSeconds: 600,
    balanceTiers: false,
    seed: 1,
    ...overrides,
  };
}

// Full N×C matrix sweeps can exceed Vitest's 5s default under V8 coverage instrumentation.
const MATRIX_TEST_TIMEOUT_MS = 20_000;

describe('scheduler', () => {
  it(
    'maintains zero intra-round duplicates and gamesSpread <= 1 across all N=4..24 and C=1..6 in doubles',
    () => {
      for (let n = 4; n <= 24; n += 1) {
        for (let c = 1; c <= 6; c += 1) {
          const players = makePlayers(n);
          const courtIds = ALL_COURT_IDS.slice(0, c);
          const targetRounds = pickMatrixRoundHorizon(n, c, 'doubles');
          const config = makeConfig({
            mode: 'doubles',
            courtIds,
            targetRounds,
            seed: n * 10 + c,
          });

          const rounds = generateSchedule(players, config);
          const metrics = evaluateFairness(players, rounds, 'doubles');
          const expectedCourts = getEffectiveCourts(courtIds, n, 'doubles');

          expect(rounds).toHaveLength(targetRounds);
          expect(metrics.hasIntraRoundDuplicate).toBe(false);
          expect(metrics.gamesSpread).toBeLessThanOrEqual(1);
          expect(metrics.backToBackPartnerRepeats).toBe(0);
          expect(metrics.maxConsecutiveSitOuts).toBeLessThanOrEqual(
            metrics.allowedConsecutiveSitOuts,
          );

          for (const round of rounds) {
            expect(round.matches).toHaveLength(expectedCourts.length);
            expect(round.restingPlayerIds).toHaveLength(
              n - expectedCourts.length * 4,
            );
            expect(round.matches.map((m) => m.courtId)).toEqual(expectedCourts);
          }
        }
      }
    },
    MATRIX_TEST_TIMEOUT_MS,
  );

  it(
    'maintains zero intra-round duplicates and gamesSpread <= 1 across all N=2..24 and C=1..6 in singles',
    () => {
      for (let n = 2; n <= 24; n += 1) {
        for (let c = 1; c <= 6; c += 1) {
          const players = makePlayers(n);
          const courtIds = ALL_COURT_IDS.slice(0, c);
          const targetRounds = pickMatrixRoundHorizon(n, c, 'singles');
          const config = makeConfig({
            mode: 'singles',
            courtIds,
            targetRounds,
            seed: n * 17 + c,
          });

          const rounds = generateSchedule(players, config);
          const metrics = evaluateFairness(players, rounds, 'singles');
          const expectedCourts = getEffectiveCourts(courtIds, n, 'singles');

          expect(rounds).toHaveLength(targetRounds);
          expect(metrics.hasIntraRoundDuplicate).toBe(false);
          expect(metrics.gamesSpread).toBeLessThanOrEqual(1);
          expect(metrics.maxConsecutiveSitOuts).toBeLessThanOrEqual(
            metrics.allowedConsecutiveSitOuts,
          );

          for (const round of rounds) {
            expect(round.matches).toHaveLength(expectedCourts.length);
            expect(round.restingPlayerIds).toHaveLength(
              n - expectedCourts.length * 2,
            );
            expect(round.matches.map((m) => m.courtId)).toEqual(expectedCourts);
          }
        }
      }
    },
    MATRIX_TEST_TIMEOUT_MS,
  );

  it('preserves exact selected courtIds sorted canonically and ignores excess courts', () => {
    const players8 = makePlayers(8);
    const rounds8 = generateSchedule(
      players8,
      makeConfig({ courtIds: ['C4', 'C2'], targetRounds: 5 }),
    );

    expect(rounds8).toHaveLength(5);

    for (const round of rounds8) {
      expect(round.matches.map((m) => m.courtId)).toEqual(['C2', 'C4']);
      expect(round.matches.map((m) => m.matchId)).toEqual([
        `r${round.roundIndex}-C2`,
        `r${round.roundIndex}-C4`,
      ]);
    }

    const players6 = makePlayers(6);
    const rounds6 = generateSchedule(
      players6,
      makeConfig({ courtIds: ['C6', 'C2', 'C4'], targetRounds: 4 }),
    );

    for (const round of rounds6) {
      expect(round.matches.map((m) => m.courtId)).toEqual(['C2']);
      expect(round.restingPlayerIds).toHaveLength(2);
    }
  });

  it('orders restingPlayerIds by canonical player number', () => {
    const shuffledInput = makePlayers(7).reverse();
    const rounds = generateSchedule(
      shuffledInput,
      makeConfig({ courtIds: ['C1'], targetRounds: 6 }),
    );

    const numberById = new Map(shuffledInput.map((p) => [p.id, p.number]));

    for (const round of rounds) {
      const restNumbers = round.restingPlayerIds.map(
        (id) => numberById.get(id) ?? -1,
      );
      const sortedRestNumbers = [...restNumbers].sort((a, b) => a - b);

      expect(restNumbers).toEqual(sortedRestNumbers);
    }
  });

  it('guarantees all 3 distinct partner pairings in first 3 rounds for 4-player doubles', () => {
    const players = makePlayers(4);
    const rounds3 = generateSchedule(
      players,
      makeConfig({ courtIds: ['C1', 'C2'], targetRounds: 3, seed: 42 }),
    );
    const metrics3 = evaluateFairness(players, rounds3, 'doubles');

    expect(rounds3).toHaveLength(3);
    expect(metrics3.totalPossiblePartnerPairs).toBe(6);
    expect(metrics3.uncoveredPartnerPairs).toBe(0);
    expect(metrics3.partnerCoverageRate).toBe(1);
    expect(metrics3.maxPartnerPairCount).toBe(1);
    expect(metrics3.backToBackPartnerRepeats).toBe(0);

    const rounds6 = generateSchedule(
      players,
      makeConfig({ courtIds: ['C1'], targetRounds: 6, seed: 42 }),
    );
    const metrics6 = evaluateFairness(players, rounds6, 'doubles');

    expect(rounds6).toHaveLength(6);
    expect(metrics6.gamesSpread).toBe(0);
    expect(metrics6.backToBackPartnerRepeats).toBe(0);
    expect(metrics6.maxPartnerPairCount).toBe(2);
  });

  it('is deterministic for a given seed and varies Round 1 pairings across seeds', () => {
    const players8 = makePlayers(8);
    const first = generateSchedule(
      players8,
      makeConfig({ courtIds: ['C1', 'C2'], targetRounds: 6, seed: 7 }),
    );
    const second = generateSchedule(
      players8,
      makeConfig({ courtIds: ['C1', 'C2'], targetRounds: 6, seed: 7 }),
    );
    const otherSeed = generateSchedule(
      players8,
      makeConfig({ courtIds: ['C1', 'C2'], targetRounds: 6, seed: 99 }),
    );

    expect(first).toEqual(second);
    expect(first[0]).not.toEqual(otherSeed[0]);

    const players4 = makePlayers(4);
    const round1Signatures = new Set<string>();

    for (let seed = 1; seed <= 12; seed += 1) {
      const rounds = generateSchedule(
        players4,
        makeConfig({ courtIds: ['C1'], targetRounds: 3, seed }),
      );
      const match = rounds[0]?.matches[0];
      const pairA = [...(match?.teamA.playerIds ?? [])].sort().join(',');
      const pairB = [...(match?.teamB.playerIds ?? [])].sort().join(',');
      round1Signatures.add([pairA, pairB].sort().join('|'));
    }

    expect(round1Signatures.size).toBeGreaterThan(1);
  });

  it('balances skill tiers when balanceTiers is enabled', () => {
    const players = makePlayers(8, {
      tierFn: (idx) => (idx < 4 ? 'A' : 'C'),
    });
    const rounds = generateSchedule(
      players,
      makeConfig({
        courtIds: ['C1', 'C2'],
        targetRounds: 1,
        balanceTiers: true,
        seed: 5,
      }),
    );
    const tierScore = new Map(
      players.map((p) => [p.id, p.tier === 'A' ? 3 : 1]),
    );

    const round0 = rounds[0];

    expect(round0).toBeDefined();

    for (const match of round0?.matches ?? []) {
      const sumA = match.teamA.playerIds.reduce(
        (acc, id) => acc + (tierScore.get(id) ?? 2),
        0,
      );
      const sumB = match.teamB.playerIds.reduce(
        (acc, id) => acc + (tierScore.get(id) ?? 2),
        0,
      );

      expect(Math.abs(sumA - sumB)).toBe(0);
    }
  });

  it('balances skill tiers across multi-round sessions without A+A vs C+C blowouts', () => {
    const players = makePlayers(8, {
      tierFn: (idx) => (idx < 4 ? 'A' : 'C'),
    });
    const tierScore = new Map(
      players.map((p) => [p.id, p.tier === 'A' ? 3 : 1]),
    );

    for (let seed = 1; seed <= 10; seed += 1) {
      const rounds = generateSchedule(
        players,
        makeConfig({
          courtIds: ['C1', 'C2'],
          targetRounds: 10,
          balanceTiers: true,
          seed,
        }),
      );
      const metrics = evaluateFairness(players, rounds, 'doubles');

      expect(metrics.gamesSpread).toBeLessThanOrEqual(1);
      expect(metrics.backToBackPartnerRepeats).toBe(0);

      for (const match of rounds[0]?.matches ?? []) {
        const sumA = match.teamA.playerIds.reduce(
          (acc, id) => acc + (tierScore.get(id) ?? 2),
          0,
        );
        const sumB = match.teamB.playerIds.reduce(
          (acc, id) => acc + (tierScore.get(id) ?? 2),
          0,
        );

        expect(Math.abs(sumA - sumB)).toBe(0);
      }

      for (const round of rounds) {
        for (const match of round.matches) {
          const sumA = match.teamA.playerIds.reduce(
            (acc, id) => acc + (tierScore.get(id) ?? 2),
            0,
          );
          const sumB = match.teamB.playerIds.reduce(
            (acc, id) => acc + (tierScore.get(id) ?? 2),
            0,
          );

          expect(Math.abs(sumA - sumB)).toBeLessThanOrEqual(2);
        }
      }
    }
  });

  it('prioritizes balanced A+C pairings in 4-player 1-court doubles while covering all 3 partner pairs', () => {
    const players = makePlayers(4, {
      tierFn: (idx) => (idx < 2 ? 'A' : 'C'),
    });
    const tierById = new Map(players.map((p) => [p.id, p.tier]));

    for (let seed = 1; seed <= 12; seed += 1) {
      const rounds = generateSchedule(
        players,
        makeConfig({
          courtIds: ['C1'],
          targetRounds: 3,
          balanceTiers: true,
          seed,
        }),
      );

      expect(rounds).toHaveLength(3);

      for (const round of rounds.slice(0, 2)) {
        const match = round.matches[0];

        expect(match).toBeDefined();

        const teamATiers = [...(match?.teamA.playerIds ?? [])]
          .map((id) => tierById.get(id))
          .sort();
        const teamBTiers = [...(match?.teamB.playerIds ?? [])]
          .map((id) => tierById.get(id))
          .sort();

        expect(teamATiers).toEqual(['A', 'C']);
        expect(teamBTiers).toEqual(['A', 'C']);
      }

      const metrics = evaluateFairness(players, rounds, 'doubles');

      expect(metrics.totalPossiblePartnerPairs).toBe(6);
      expect(metrics.uncoveredPartnerPairs).toBe(0);
      expect(metrics.partnerCoverageRate).toBe(1);
      expect(metrics.maxPartnerPairCount).toBe(1);
      expect(metrics.backToBackPartnerRepeats).toBe(0);
    }
  });

  it('integrates late-join players with gamesOffset fairly without double-booking or starving', () => {
    const initialPlayers = makePlayers(8);
    const config = makeConfig({
      courtIds: ['C1', 'C2'],
      targetRounds: 10,
      seed: 12,
    });
    const initialRounds = generateSchedule(initialPlayers, config);
    const lockedRounds = initialRounds.slice(0, 4);

    const latePlayer: Player = {
      id: 'p9',
      number: 9,
      name: 'メンバー 9',
      tier: 'B',
      active: true,
      joinedAtRound: 4,
      gamesOffset: 4,
    };
    const updatedPlayers = [...initialPlayers, latePlayer];
    const updatedRounds = regenerateRemainingRounds(
      lockedRounds,
      updatedPlayers,
      config,
    );

    expect(updatedRounds).toHaveLength(10);
    expect(updatedRounds.slice(0, 4)).toEqual(lockedRounds);

    const effectiveTotals = new Map<string, number>();

    for (const player of updatedPlayers) {
      effectiveTotals.set(player.id, player.gamesOffset ?? 0);
    }

    for (const round of updatedRounds) {
      for (const match of round.matches) {
        for (const id of [...match.teamA.playerIds, ...match.teamB.playerIds]) {
          effectiveTotals.set(id, (effectiveTotals.get(id) ?? 0) + 1);
        }
      }
    }

    const counts = [...effectiveTotals.values()];
    const minTotal = Math.min(...counts);
    const maxTotal = Math.max(...counts);

    expect(maxTotal - minTotal).toBeLessThanOrEqual(1);
    expect(
      evaluateFairness(updatedPlayers, updatedRounds, 'doubles')
        .hasIntraRoundDuplicate,
    ).toBe(false);
  });

  it('keeps locked scored rounds untouched while updating future rounds when players pause or leave', () => {
    const players = makePlayers(8);
    const config = makeConfig({
      courtIds: ['C1', 'C2'],
      targetRounds: 6,
      seed: 3,
    });
    const initialRounds = generateSchedule(players, config);

    const scoredLocked: Round[] = initialRounds
      .slice(0, 2)
      .map((round, idx) => ({
        ...round,
        matches: round.matches.map((m, mIdx) =>
          mIdx === 0
            ? {
                ...m,
                score: {
                  teamAScore: 21,
                  teamBScore: 15 + idx,
                  updatedAt: 1000 + idx,
                },
              }
            : m,
        ),
      }));

    const modifiedPlayers = players
      .filter((p) => p.id !== 'p8')
      .map((p) => (p.id === 'p2' ? { ...p, active: false } : p));

    const nextRounds = regenerateRemainingRounds(
      scoredLocked,
      modifiedPlayers,
      config,
    );

    expect(nextRounds).toHaveLength(6);
    expect(nextRounds.slice(0, 2)).toEqual(scoredLocked);

    for (const futureRound of nextRounds.slice(2)) {
      expect(futureRound.matches).toHaveLength(1);
      const allIdsInRound = [
        ...futureRound.matches.flatMap((m) => [
          ...m.teamA.playerIds,
          ...m.teamB.playerIds,
        ]),
        ...futureRound.restingPlayerIds,
      ];

      expect(allIdsInRound).not.toContain('p2');
      expect(allIdsInRound).not.toContain('p8');
      expect(allIdsInRound).toHaveLength(6);
    }

    expect(
      evaluateFairness(modifiedPlayers, nextRounds, 'doubles')
        .hasIntraRoundDuplicate,
    ).toBe(false);
  });

  it('handles edge cases cleanly (insufficient active players, zero targetRounds, empty courts)', () => {
    const threePlayers = makePlayers(3);

    expect(
      generateSchedule(threePlayers, makeConfig({ mode: 'doubles' })),
    ).toEqual([]);
    expect(
      generateSchedule(
        makePlayers(8),
        makeConfig({ courtIds: [] as CourtId[] }),
      ),
    ).toEqual([]);
    expect(
      generateSchedule(makePlayers(8), makeConfig({ targetRounds: 0 })),
    ).toEqual([]);

    const locked: Round[] = [
      {
        roundIndex: 0,
        matches: [
          {
            matchId: 'r0-C1',
            courtId: 'C1',
            teamA: { playerIds: ['p1', 'p2'] },
            teamB: { playerIds: ['p3', 'p4'] },
            score: { teamAScore: 21, teamBScore: 19, updatedAt: 500 },
          },
        ],
        restingPlayerIds: [],
      },
    ];

    expect(
      regenerateRemainingRounds(
        locked,
        makePlayers(8, { inactiveIndices: [0, 1, 2, 3, 4, 5, 6, 7] }),
        makeConfig({ mode: 'doubles' as MatchMode, targetRounds: 4 }),
      ),
    ).toEqual(locked);

    expect(
      regenerateRemainingRounds(
        locked,
        makePlayers(4),
        makeConfig({ courtIds: ['C1'], targetRounds: 1 }),
      ),
    ).toEqual(locked);
  });

  it('breaks up 4-player cohort lock-in in 8-player 1-court doubles while balancing rests and coverage', () => {
    const players = makePlayers(8);
    const rounds10 = generateSchedule(
      players,
      makeConfig({ courtIds: ['C1'], targetRounds: 10, seed: 1 }),
    );
    const metrics10 = evaluateFairness(players, rounds10, 'doubles');

    expect(rounds10).toHaveLength(10);
    expect(metrics10.hasIntraRoundDuplicate).toBe(false);
    expect(metrics10.backToBackPartnerRepeats).toBe(0);
    expect(metrics10.maxConsecutiveSitOuts).toBeLessThanOrEqual(2);
    expect(metrics10.maxConsecutiveSitOuts).toBeLessThanOrEqual(
      metrics10.allowedConsecutiveSitOuts,
    );
    expect(
      metrics10.totalPossiblePartnerPairs - metrics10.uncoveredPartnerPairs,
    ).toBeGreaterThanOrEqual(18);
    expect(
      metrics10.totalPossibleOpponentPairs - metrics10.uncoveredOpponentPairs,
    ).toBeGreaterThanOrEqual(24);

    for (let len = 1; len <= 10; len += 1) {
      const prefixMetrics = evaluateFairness(
        players,
        rounds10.slice(0, len),
        'doubles',
      );

      expect(prefixMetrics.gamesSpread).toBeLessThanOrEqual(1);
    }

    const round0Players = new Set([
      ...(rounds10[0]?.matches[0]?.teamA.playerIds ?? []),
      ...(rounds10[0]?.matches[0]?.teamB.playerIds ?? []),
    ]);
    const round2Players = new Set([
      ...(rounds10[2]?.matches[0]?.teamA.playerIds ?? []),
      ...(rounds10[2]?.matches[0]?.teamB.playerIds ?? []),
    ]);

    expect(round2Players).not.toEqual(round0Players);

    const multiSitCounts = new Map<string, number>(
      players.map((p) => [p.id, 0]),
    );
    const streak = new Map<string, number>(players.map((p) => [p.id, 0]));

    for (const round of rounds10) {
      const restingSet = new Set(round.restingPlayerIds);

      for (const p of players) {
        if (restingSet.has(p.id)) {
          const nextStreak = (streak.get(p.id) ?? 0) + 1;
          streak.set(p.id, nextStreak);

          if (nextStreak === 2) {
            multiSitCounts.set(p.id, (multiSitCounts.get(p.id) ?? 0) + 1);
          }
        } else {
          streak.set(p.id, 0);
        }
      }
    }

    const multiValues = [...multiSitCounts.values()];

    expect(
      Math.max(...multiValues) - Math.min(...multiValues),
    ).toBeLessThanOrEqual(2);

    const rounds14 = generateSchedule(
      players,
      makeConfig({ courtIds: ['C1'], targetRounds: 14, seed: 1 }),
    );
    const metrics14 = evaluateFairness(players, rounds14, 'doubles');

    expect(metrics14.gamesSpread).toBe(0);
    expect(metrics14.maxConsecutiveSitOuts).toBeLessThanOrEqual(2);
    expect(metrics14.partnerCoverageRate).toBe(1);
    expect(metrics14.opponentCoverageRate).toBe(1);
  });

  it('mixes cohorts cleanly across 16-player 2-court doubles, 12-player 1-court doubles, and 4-player 1-court singles', () => {
    const players16 = makePlayers(16);
    const rounds16 = generateSchedule(
      players16,
      makeConfig({ courtIds: ['C1', 'C2'], targetRounds: 10, seed: 2 }),
    );
    const metrics16 = evaluateFairness(players16, rounds16, 'doubles');

    expect(metrics16.gamesSpread).toBe(0);
    expect(metrics16.maxConsecutiveSitOuts).toBeLessThanOrEqual(2);
    expect(metrics16.backToBackPartnerRepeats).toBe(0);
    expect(
      metrics16.totalPossiblePartnerPairs - metrics16.uncoveredPartnerPairs,
    ).toBeGreaterThanOrEqual(36);
    expect(
      metrics16.totalPossibleOpponentPairs - metrics16.uncoveredOpponentPairs,
    ).toBeGreaterThanOrEqual(64);

    const players12 = makePlayers(12);
    const rounds12 = generateSchedule(
      players12,
      makeConfig({ courtIds: ['C1'], targetRounds: 12, seed: 3 }),
    );
    const metrics12 = evaluateFairness(players12, rounds12, 'doubles');

    expect(metrics12.gamesSpread).toBe(0);
    expect(metrics12.maxConsecutiveSitOuts).toBeLessThanOrEqual(3);
    expect(metrics12.backToBackPartnerRepeats).toBe(0);
    expect(
      metrics12.totalPossiblePartnerPairs - metrics12.uncoveredPartnerPairs,
    ).toBeGreaterThanOrEqual(22);
    expect(
      metrics12.totalPossibleOpponentPairs - metrics12.uncoveredOpponentPairs,
    ).toBeGreaterThanOrEqual(36);

    const players4 = makePlayers(4);
    const rounds4Singles = generateSchedule(
      players4,
      makeConfig({
        mode: 'singles',
        courtIds: ['C1'],
        targetRounds: 6,
        seed: 1,
      }),
    );
    const metrics4Singles = evaluateFairness(
      players4,
      rounds4Singles,
      'singles',
    );

    expect(metrics4Singles.gamesSpread).toBe(0);
    expect(metrics4Singles.maxConsecutiveSitOuts).toBeLessThanOrEqual(2);
    expect(metrics4Singles.opponentCoverageRate).toBe(1);
  });

  it('varies Round 2 C1 pairings across seeds when Round 1 is locked', () => {
    const players = makePlayers(8);
    const initial = generateSchedule(
      players,
      makeConfig({ courtIds: ['C1', 'C2'], targetRounds: 10, seed: 1 }),
    );
    const locked = initial.slice(0, 1);
    const signatures = new Set<string>();

    for (let seed = 1; seed <= 5; seed += 1) {
      const updated = regenerateRemainingRounds(
        locked,
        players,
        makeConfig({ courtIds: ['C1', 'C2'], targetRounds: 10, seed }),
      );
      const match = updated[1]?.matches[0];
      const teamA = [...(match?.teamA.playerIds ?? [])].sort().join(',');
      const teamB = [...(match?.teamB.playerIds ?? [])].sort().join(',');
      signatures.add([teamA, teamB].sort().join('|'));
    }

    expect(signatures.size).toBeGreaterThan(1);
  });
});
