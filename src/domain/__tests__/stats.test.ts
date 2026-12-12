import { describe, expect, it } from 'vitest';
import {
  ALL_COURT_IDS,
  calculatePlayerStats,
  clampRound,
  evaluateFairness,
  getDefaultTargetRounds,
  getEffectiveCourts,
  getExpectedMaxConsecutiveSitOuts,
  getMaxPlayableCourts,
  MAX_PLAYERS,
  MAX_SCORE_VALUE,
  MIN_PLAYERS_BY_MODE,
  mulberry32,
  type Player,
  playersPerCourt,
  type Round,
  shuffleWithRng,
  sortCourtIds,
} from '@/domain';

function makePlayers(count: number, activeMask?: readonly boolean[]): Player[] {
  return Array.from({ length: count }, (_, idx) => ({
    id: `p${idx + 1}`,
    number: idx + 1,
    name: `Player ${idx + 1}`,
    tier: 'B',
    active: activeMask?.[idx] ?? true,
  }));
}

describe('domain invariants & prng', () => {
  it('computes court counts, sorting, and clamping accurately', () => {
    expect(ALL_COURT_IDS).toEqual(['C1', 'C2', 'C3', 'C4', 'C5', 'C6']);
    expect(MIN_PLAYERS_BY_MODE).toEqual({ doubles: 4, singles: 2 });
    expect(MAX_PLAYERS).toBe(24);
    expect(MAX_SCORE_VALUE).toBe(999);
    expect(playersPerCourt('doubles')).toBe(4);
    expect(playersPerCourt('singles')).toBe(2);

    expect(sortCourtIds(['C5', 'C2', 'C5', 'C1'])).toEqual(['C1', 'C2', 'C5']);

    expect(getMaxPlayableCourts(3, 'doubles')).toBe(0);
    expect(getMaxPlayableCourts(8, 'doubles')).toBe(2);
    expect(getMaxPlayableCourts(24, 'doubles')).toBe(6);
    expect(getMaxPlayableCourts(24, 'singles')).toBe(6);
    expect(getMaxPlayableCourts(-5, 'singles')).toBe(0);

    expect(getEffectiveCourts(['C4', 'C2', 'C6'], 9, 'doubles')).toEqual([
      'C2',
      'C4',
    ]);
    expect(getEffectiveCourts(['C4', 'C2'], 3, 'doubles')).toEqual([]);

    expect(clampRound(2, 5)).toBe(2);
    expect(clampRound(-3, 5)).toBe(0);
    expect(clampRound(99, 5)).toBe(4);
    expect(clampRound(1, 0)).toBe(0);
    expect(clampRound(Number.NaN, 5)).toBe(0);

    expect(getDefaultTargetRounds(4, 1, 'doubles')).toBe(3);
    expect(getDefaultTargetRounds(4, 2, 'doubles')).toBe(3);
    expect(getDefaultTargetRounds(3, 1, 'doubles')).toBe(0);
    expect(getDefaultTargetRounds(8, 0, 'doubles')).toBe(0);
    expect(getDefaultTargetRounds(8, 2, 'doubles')).toBeGreaterThanOrEqual(6);
    expect(getDefaultTargetRounds(24, 6, 'doubles')).toBeLessThanOrEqual(24);

    expect(getExpectedMaxConsecutiveSitOuts(4, 1, 'doubles')).toBe(0);
    expect(getExpectedMaxConsecutiveSitOuts(5, 1, 'doubles')).toBe(1);
    expect(getExpectedMaxConsecutiveSitOuts(7, 1, 'doubles')).toBe(1);
    expect(getExpectedMaxConsecutiveSitOuts(8, 1, 'doubles')).toBe(2);
    expect(getExpectedMaxConsecutiveSitOuts(11, 1, 'doubles')).toBe(2);
    expect(getExpectedMaxConsecutiveSitOuts(12, 1, 'doubles')).toBe(3);
    expect(getExpectedMaxConsecutiveSitOuts(4, 1, 'singles')).toBe(2);
    expect(getExpectedMaxConsecutiveSitOuts(8, 0, 'doubles')).toBe(0);
  });

  it('produces deterministic PRNG sequences and non-mutating shuffles', () => {
    const rngA = mulberry32(123);
    const rngB = mulberry32(123);
    const rngC = mulberry32(456);

    const seqA = Array.from({ length: 10 }, () => rngA());
    const seqB = Array.from({ length: 10 }, () => rngB());
    const seqC = Array.from({ length: 10 }, () => rngC());

    expect(seqA).toEqual(seqB);
    expect(seqA).not.toEqual(seqC);

    for (const value of seqA) {
      expect(value).toBeGreaterThanOrEqual(0);
      expect(value).toBeLessThan(1);
    }

    const original = [1, 2, 3, 4, 5, 6];
    const shuffled = shuffleWithRng(original, mulberry32(77));

    expect(original).toEqual([1, 2, 3, 4, 5, 6]);
    expect(shuffled).toHaveLength(6);
    expect([...shuffled].sort((a, b) => a - b)).toEqual(original);
  });
});

describe('stats & fairness evaluation', () => {
  it('calculates wins, losses, draws, pointDiff, winRate, and rest streaks', () => {
    const players = makePlayers(6, [true, true, true, true, true, false]);
    const rounds: Round[] = [
      {
        roundIndex: 0,
        matches: [
          {
            matchId: 'r0-C1',
            courtId: 'C1',
            teamA: { playerIds: ['p1', 'p2'] },
            teamB: { playerIds: ['p3', 'p4'] },
            score: { teamAScore: 21, teamBScore: 15, updatedAt: 100 },
          },
        ],
        restingPlayerIds: ['p5'],
      },
      {
        roundIndex: 1,
        matches: [
          {
            matchId: 'r1-C1',
            courtId: 'C1',
            teamA: { playerIds: ['p1', 'p3'] },
            teamB: { playerIds: ['p2', 'p4'] },
            score: { teamAScore: 18, teamBScore: 18, updatedAt: 200 },
          },
        ],
        restingPlayerIds: ['p5'],
      },
      {
        roundIndex: 2,
        matches: [
          {
            matchId: 'r2-C1',
            courtId: 'C1',
            teamA: { playerIds: ['p1', 'p5'] },
            teamB: { playerIds: ['p2', 'p3'] },
          },
        ],
        restingPlayerIds: ['p4'],
      },
    ];

    const stats = calculatePlayerStats(players, rounds);
    const byId = new Map(stats.map((s) => [s.playerId, s]));

    expect(byId.get('p1')).toEqual({
      playerId: 'p1',
      gamesScheduled: 3,
      completedMatches: 2,
      restCount: 0,
      maxConsecutiveRests: 0,
      wins: 1,
      losses: 0,
      draws: 1,
      pointsFor: 39,
      pointsAgainst: 33,
      pointDiff: 6,
      winRate: 0.5,
    });

    expect(byId.get('p4')).toEqual({
      playerId: 'p4',
      gamesScheduled: 2,
      completedMatches: 2,
      restCount: 1,
      maxConsecutiveRests: 1,
      wins: 0,
      losses: 1,
      draws: 1,
      pointsFor: 33,
      pointsAgainst: 39,
      pointDiff: -6,
      winRate: 0,
    });

    expect(byId.get('p5')).toEqual({
      playerId: 'p5',
      gamesScheduled: 1,
      completedMatches: 0,
      restCount: 2,
      maxConsecutiveRests: 2,
      wins: 0,
      losses: 0,
      draws: 0,
      pointsFor: 0,
      pointsAgainst: 0,
      pointDiff: 0,
      winRate: 0,
    });

    expect(byId.get('p6')).toEqual({
      playerId: 'p6',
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
    });
  });

  it('evaluates partner coverage, back-to-back repeats, duplicates, and empty rounds', () => {
    const players = makePlayers(4);
    const roundsWithRepeatAndDup: Round[] = [
      {
        roundIndex: 0,
        matches: [
          {
            matchId: 'r0-C1',
            courtId: 'C1',
            teamA: { playerIds: ['p1', 'p2'] },
            teamB: { playerIds: ['p3', 'p4'] },
          },
        ],
        restingPlayerIds: [],
      },
      {
        roundIndex: 1,
        matches: [
          {
            matchId: 'r1-C1',
            courtId: 'C1',
            teamA: { playerIds: ['p1', 'p2'] },
            teamB: { playerIds: ['p3', 'p4'] },
          },
        ],
        restingPlayerIds: ['p4'],
      },
    ];

    const metrics = evaluateFairness(
      players,
      roundsWithRepeatAndDup,
      'doubles',
    );

    expect(metrics.minGames).toBe(2);
    expect(metrics.maxGames).toBe(2);
    expect(metrics.gamesSpread).toBe(0);
    expect(metrics.allowedConsecutiveSitOuts).toBe(1);
    expect(metrics.backToBackPartnerRepeats).toBe(2);
    expect(metrics.totalPossiblePartnerPairs).toBe(6);
    expect(metrics.uncoveredPartnerPairs).toBe(4);
    expect(metrics.partnerCoverageRate).toBeCloseTo(2 / 6);
    expect(metrics.totalPossibleOpponentPairs).toBe(6);
    expect(metrics.uncoveredOpponentPairs).toBe(2);
    expect(metrics.opponentCoverageRate).toBeCloseTo(4 / 6);
    expect(metrics.maxPartnerPairCount).toBe(2);
    expect(metrics.maxOpponentPairCount).toBe(2);
    expect(metrics.hasIntraRoundDuplicate).toBe(true);

    const emptyDoubles = evaluateFairness(players, [], 'doubles');

    expect(emptyDoubles).toEqual({
      minGames: 0,
      maxGames: 0,
      gamesSpread: 0,
      maxConsecutiveSitOuts: 0,
      allowedConsecutiveSitOuts: 0,
      backToBackPartnerRepeats: 0,
      uncoveredPartnerPairs: 6,
      totalPossiblePartnerPairs: 6,
      partnerCoverageRate: 0,
      uncoveredOpponentPairs: 6,
      totalPossibleOpponentPairs: 6,
      opponentCoverageRate: 0,
      maxPartnerPairCount: 0,
      maxOpponentPairCount: 0,
      hasIntraRoundDuplicate: false,
    });

    const singlesRounds: Round[] = [
      {
        roundIndex: 0,
        matches: [
          {
            matchId: 'r0-C1',
            courtId: 'C1',
            teamA: { playerIds: ['p1'] },
            teamB: { playerIds: ['p2'] },
          },
        ],
        restingPlayerIds: ['p3', 'p4'],
      },
    ];
    const singlesMetrics = evaluateFairness(players, singlesRounds, 'singles');

    expect(singlesMetrics.allowedConsecutiveSitOuts).toBe(2);
    expect(singlesMetrics.totalPossiblePartnerPairs).toBe(0);
    expect(singlesMetrics.uncoveredPartnerPairs).toBe(0);
    expect(singlesMetrics.partnerCoverageRate).toBe(0);
    expect(singlesMetrics.totalPossibleOpponentPairs).toBe(6);
    expect(singlesMetrics.uncoveredOpponentPairs).toBe(5);
    expect(singlesMetrics.opponentCoverageRate).toBeCloseTo(1 / 6);
    expect(singlesMetrics.maxOpponentPairCount).toBe(1);
    expect(singlesMetrics.hasIntraRoundDuplicate).toBe(false);
  });

  it('accounts for gamesOffset in gamesSpread for late-joining players while keeping raw minGames and maxGames', () => {
    const players: Player[] = [
      ...makePlayers(4),
      {
        id: 'p5',
        number: 5,
        name: 'Late Joiner',
        tier: 'B',
        active: true,
        joinedAtRound: 2,
        gamesOffset: 2,
      },
    ];

    const rounds: Round[] = [
      {
        roundIndex: 0,
        matches: [
          {
            matchId: 'r0-C1',
            courtId: 'C1',
            teamA: { playerIds: ['p1', 'p2'] },
            teamB: { playerIds: ['p3', 'p4'] },
          },
        ],
        restingPlayerIds: [],
      },
      {
        roundIndex: 1,
        matches: [
          {
            matchId: 'r1-C1',
            courtId: 'C1',
            teamA: { playerIds: ['p1', 'p3'] },
            teamB: { playerIds: ['p2', 'p4'] },
          },
        ],
        restingPlayerIds: [],
      },
      {
        roundIndex: 2,
        matches: [
          {
            matchId: 'r2-C1',
            courtId: 'C1',
            teamA: { playerIds: ['p1', 'p5'] },
            teamB: { playerIds: ['p2', 'p3'] },
          },
        ],
        restingPlayerIds: ['p4'],
      },
      {
        roundIndex: 3,
        matches: [
          {
            matchId: 'r3-C1',
            courtId: 'C1',
            teamA: { playerIds: ['p4', 'p5'] },
            teamB: { playerIds: ['p1', 'p2'] },
          },
        ],
        restingPlayerIds: ['p3'],
      },
      {
        roundIndex: 4,
        matches: [
          {
            matchId: 'r4-C1',
            courtId: 'C1',
            teamA: { playerIds: ['p3', 'p4'] },
            teamB: { playerIds: ['p1', 'p5'] },
          },
        ],
        restingPlayerIds: ['p2'],
      },
    ];

    // Raw games: p1=5, p2=4, p3=4, p4=4, p5=3 -> raw diff would be 2,
    // Effective games with p5.gamesOffset=2: p1=5, p2=4, p3=4, p4=4, p5=5 -> spread is 1.
    const metrics = evaluateFairness(players, rounds, 'doubles');

    expect(metrics.minGames).toBe(3);
    expect(metrics.maxGames).toBe(5);
    expect(metrics.gamesSpread).toBe(1);
    expect(metrics.hasIntraRoundDuplicate).toBe(false);
  });
});
