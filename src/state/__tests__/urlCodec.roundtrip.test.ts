import { describe, expect, it } from 'vitest';
import { generateSchedule, type Round, type SessionConfig } from '@/domain';
import { createDefaultPlayers } from '../sessionStore';
import {
  decodeSessionShare,
  encodeSessionShare,
  extractScoresFromRounds,
  MAX_SHARE_ENCODED_LENGTH,
  type SharedPlayerSnapshot,
  type SharedSessionSnapshot,
} from '../urlCodec';
import { encodeRawObject, validCompactBase } from './urlCodecTestHelpers';

describe('urlCodec round-trip & compactness', () => {
  it('round-trips Japanese UTF-8 nicknames, court IDs, offsets, and scores safely with valid rounds and strips join metadata on seed-only shares', () => {
    const validLockedRounds: Round[] = [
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
            matchId: 'r1-C2',
            courtId: 'C2',
            teamA: { playerIds: ['p1', 'p3'] },
            teamB: { playerIds: ['p2', 'p4'] },
          },
        ],
        restingPlayerIds: [],
      },
    ];
    const snapshotWithRounds: SharedSessionSnapshot = {
      config: {
        mode: 'doubles',
        courtIds: ['C2', 'C1'],
        targetRounds: 2,
        timerSeconds: 600,
        balanceTiers: true,
        seed: 42,
      },
      players: [
        {
          id: 'p1',
          number: 1,
          name: '佐藤 健太',
          tier: 'A',
          active: true,
        },
        {
          id: 'p2',
          number: 2,
          name: '高橋 美咲 🏸',
          tier: 'B',
          active: true,
        },
        {
          id: 'p3',
          number: 3,
          name: '鈴木 蓮',
          tier: 'C',
          active: false,
          joinedAtRound: 1,
          gamesOffset: 2,
        },
        {
          id: 'p4',
          number: 4,
          name: '田中 陽翔',
          active: true,
        },
      ],
      currentRoundIndex: 1,
      rounds: validLockedRounds,
      scores: {
        'r0-C1': { a: 21, b: 17 },
        'r1-C2': { a: 19, b: 21 },
      },
    };

    const encoded = encodeSessionShare(snapshotWithRounds);

    expect(encoded).toMatch(/^[A-Za-z0-9_-]+$/);
    expect(encoded.length).toBeLessThanOrEqual(MAX_SHARE_ENCODED_LENGTH);

    const decoded = decodeSessionShare(encoded);

    expect(decoded).toEqual({
      config: {
        mode: 'doubles',
        courtIds: ['C1', 'C2'],
        targetRounds: 2,
        timerSeconds: 600,
        balanceTiers: true,
        seed: 42,
      },
      players: [
        {
          id: 'p1',
          number: 1,
          name: '佐藤 健太',
          tier: 'A',
          active: true,
        },
        {
          id: 'p2',
          number: 2,
          name: '高橋 美咲 🏸',
          tier: 'B',
          active: true,
        },
        {
          id: 'p3',
          number: 3,
          name: '鈴木 蓮',
          tier: 'C',
          active: false,
          joinedAtRound: 1,
          gamesOffset: 2,
        },
        {
          id: 'p4',
          number: 4,
          name: '田中 陽翔',
          active: true,
        },
      ],
      currentRoundIndex: 1,
      rounds: validLockedRounds,
      scores: {
        'r0-C1': { a: 21, b: 17 },
        'r1-C2': { a: 19, b: 21 },
      },
    });

    const seedOnlyEncoded = encodeSessionShare({
      ...snapshotWithRounds,
      rounds: undefined,
    });
    const seedOnlyDecoded = decodeSessionShare(seedOnlyEncoded);

    expect(seedOnlyDecoded).toEqual({
      config: {
        mode: 'doubles',
        courtIds: ['C1', 'C2'],
        targetRounds: 2,
        timerSeconds: 600,
        balanceTiers: true,
        seed: 42,
      },
      players: [
        {
          id: 'p1',
          number: 1,
          name: '佐藤 健太',
          tier: 'A',
          active: true,
        },
        {
          id: 'p2',
          number: 2,
          name: '高橋 美咲 🏸',
          tier: 'B',
          active: true,
        },
        {
          id: 'p3',
          number: 3,
          name: '鈴木 蓮',
          tier: 'C',
          active: false,
        },
        {
          id: 'p4',
          number: 4,
          name: '田中 陽翔',
          active: true,
        },
      ],
      currentRoundIndex: 1,
      scores: {
        'r0-C1': { a: 21, b: 17 },
        'r1-C2': { a: 19, b: 21 },
      },
    });
    expect('joinedAtRound' in (seedOnlyDecoded?.players[2] ?? {})).toBe(false);
    expect('gamesOffset' in (seedOnlyDecoded?.players[2] ?? {})).toBe(false);
  });

  it('omits empty scores cleanly when encoding', () => {
    const encoded = encodeSessionShare({
      config: {
        mode: 'singles',
        courtIds: ['C1'],
        targetRounds: 5,
        timerSeconds: 300,
        balanceTiers: false,
        seed: 1,
      },
      players: [
        { id: 'p1', number: 1, name: 'メンバー 1', active: true },
        { id: 'p2', number: 2, name: 'メンバー 2', active: true },
      ],
      currentRoundIndex: 0,
      scores: {},
    });

    const decoded = decodeSessionShare(encoded);

    expect(decoded).not.toBeNull();
    expect(decoded?.scores).toBeUndefined();
  });

  it('extracts only scored matches from rounds', () => {
    const rounds: Round[] = [
      {
        roundIndex: 0,
        matches: [
          {
            matchId: 'r0-C1',
            courtId: 'C1',
            teamA: { playerIds: ['p1', 'p2'] },
            teamB: { playerIds: ['p3', 'p4'] },
            score: { teamAScore: 21, teamBScore: 15, updatedAt: 1000 },
          },
          {
            matchId: 'r0-C2',
            courtId: 'C2',
            teamA: { playerIds: ['p5', 'p6'] },
            teamB: { playerIds: ['p7', 'p8'] },
          },
        ],
        restingPlayerIds: [],
      },
    ];

    expect(extractScoresFromRounds(rounds)).toEqual({
      'r0-C1': { a: 21, b: 15 },
    });
  });

  it('keeps 24 default players + 15 rounds + 20 scores compact (< 1600 chars) and lossless', () => {
    const players = createDefaultPlayers(24);
    const config: SessionConfig = {
      mode: 'doubles',
      courtIds: ['C1', 'C2', 'C3', 'C4', 'C5', 'C6'],
      targetRounds: 15,
      timerSeconds: 600,
      balanceTiers: false,
      seed: 1,
    };
    const rounds = generateSchedule(players, config);
    const scores: Record<string, { a: number; b: number }> = {};

    for (let i = 0; i < 20; i += 1) {
      const roundIdx = Math.floor(i / 6);
      const courtNum = (i % 6) + 1;
      scores[`r${roundIdx}-C${courtNum}`] = { a: 21, b: 14 + (i % 6) };
    }

    const encoded = encodeSessionShare({
      config,
      players,
      currentRoundIndex: 4,
      rounds,
      scores,
    });

    expect(encoded.length).toBeLessThan(1600);
    expect(encoded.length).toBeLessThan(2000);

    const decoded = decodeSessionShare(encoded);

    expect(decoded).toEqual({
      config,
      players,
      currentRoundIndex: 4,
      rounds,
      scores,
    });
  });

  it('losslessly round-trips reshuffled/custom pairings, deleted historical players, custom rest order, and singles rounds', () => {
    const doublesRounds: Round[] = [
      {
        roundIndex: 0,
        matches: [
          {
            matchId: 'r0-C1',
            courtId: 'C1',
            teamA: { playerIds: ['p1', 'p3'] },
            teamB: { playerIds: ['p2', 'p4'] },
          },
        ],
        restingPlayerIds: ['p6', 'p5'],
      },
      {
        roundIndex: 1,
        matches: [
          {
            matchId: 'r1-C1',
            courtId: 'C1',
            teamA: { playerIds: ['p1', 'p4'] },
            teamB: { playerIds: ['p2', 'p5'] },
          },
        ],
        restingPlayerIds: ['p6'],
      },
    ];

    // Note: p3 was deleted from players after round 0, and restingPlayerIds has custom order ['p6', 'p5']
    const doublesSnapshot: SharedSessionSnapshot = {
      config: {
        mode: 'doubles',
        courtIds: ['C1'],
        targetRounds: 2,
        timerSeconds: 420,
        balanceTiers: true,
        seed: 99,
      },
      players: [
        { id: 'p1', number: 1, name: '佐藤', tier: 'A', active: true },
        { id: 'p2', number: 2, name: '鈴木', tier: 'B', active: true },
        { id: 'p4', number: 4, name: '高橋', active: true },
        {
          id: 'p5',
          number: 5,
          name: '田中',
          tier: 'C',
          active: true,
          joinedAtRound: 0,
          gamesOffset: 0,
        },
        { id: 'p6', number: 6, name: '伊藤', tier: 'B', active: false },
      ],
      currentRoundIndex: 1,
      rounds: doublesRounds,
      scores: { 'r0-C1': { a: 21, b: 19 } },
    };

    const decodedDoubles = decodeSessionShare(
      encodeSessionShare(doublesSnapshot),
    );

    expect(decodedDoubles).toEqual(doublesSnapshot);

    const singlesRounds: Round[] = [
      {
        roundIndex: 0,
        matches: [
          {
            matchId: 'r0-C1',
            courtId: 'C1',
            teamA: { playerIds: ['p2'] },
            teamB: { playerIds: ['p1'] },
          },
        ],
        restingPlayerIds: ['p3'],
      },
    ];
    const singlesSnapshot: SharedSessionSnapshot = {
      config: {
        mode: 'singles',
        courtIds: ['C1'],
        targetRounds: 1,
        timerSeconds: 300,
        balanceTiers: false,
        seed: 5,
      },
      players: [
        { id: 'p1', number: 1, name: 'メンバー 1', tier: 'A', active: true },
        { id: 'p2', number: 2, name: 'メンバー 2', tier: 'B', active: true },
        { id: 'p3', number: 3, name: 'メンバー 3', tier: 'C', active: true },
      ],
      currentRoundIndex: 0,
      rounds: singlesRounds,
    };

    expect(decodeSessionShare(encodeSessionShare(singlesSnapshot))).toEqual(
      singlesSnapshot,
    );

    // 24-player 6-court 40-round snapshot with 15 scores & mixed tiers/offsets stays within 2,850-byte QR budget
    const defaultPlayers24: SharedPlayerSnapshot[] = Array.from(
      { length: 24 },
      (_, idx) => {
        const num = idx + 1;

        return {
          id: `p${num}`,
          number: num,
          name: `メンバー ${num}`,
          tier: num % 3 === 0 ? 'A' : num % 5 === 0 ? 'C' : 'B',
          active: true,
          ...(num === 24 ? { joinedAtRound: 2, gamesOffset: 2 } : {}),
        };
      },
    );
    const config24: SessionConfig = {
      mode: 'doubles',
      courtIds: ['C1', 'C2', 'C3', 'C4', 'C5', 'C6'],
      targetRounds: 40,
      timerSeconds: 600,
      balanceTiers: true,
      seed: 1,
    };
    const rounds24 = generateSchedule(
      defaultPlayers24.map((p) => ({ ...p })),
      config24,
    );
    const scores24: Record<string, { a: number; b: number }> = {};
    let recordedCount = 0;

    for (const round of rounds24) {
      for (const match of round.matches) {
        if (recordedCount < 15) {
          scores24[match.matchId] = { a: 21, b: 17 };
          recordedCount += 1;
        }
      }
    }

    const encoded24 = encodeSessionShare({
      config: config24,
      players: defaultPlayers24,
      currentRoundIndex: 3,
      rounds: rounds24,
      scores: scores24,
    });
    const fullUrlBytes = new TextEncoder().encode(
      `https://rally-draw.example.com/match?share=${encoded24}`,
    ).length;

    expect(fullUrlBytes).toBeLessThanOrEqual(2850);
    expect(decodeSessionShare(encoded24)?.players[0]?.name).toBe('メンバー 1');
    expect(decodeSessionShare(encoded24)?.players[23]?.name).toBe(
      'メンバー 24',
    );
  });

  it('round-trips scores in 100..999 intact through encodeSessionShare/decodeSessionShare', () => {
    const players = createDefaultPlayers(4);
    const config: SessionConfig = {
      mode: 'doubles',
      courtIds: ['C1'],
      targetRounds: 3,
      timerSeconds: 600,
      balanceTiers: false,
      seed: 1,
    };
    const rounds = generateSchedule(players, config);
    const scores = {
      'r0-C1': { a: 100, b: 120 },
      'r1-C1': { a: 555, b: 432 },
      'r2-C1': { a: 999, b: 101 },
    };

    const encoded = encodeSessionShare({
      config,
      players,
      currentRoundIndex: 2,
      rounds,
      scores,
    });

    const decoded = decodeSessionShare(encoded);

    expect(decoded).not.toBeNull();
    expect(decoded?.scores).toEqual(scores);
  });

  it('round-trips player numbers above 999 up to 999_999 and rejects numbers above the ceiling', () => {
    const encoded = encodeSessionShare({
      config: {
        mode: 'doubles',
        courtIds: ['C1'],
        targetRounds: 2,
        timerSeconds: 600,
        balanceTiers: false,
        seed: 1,
      },
      players: [
        {
          id: 'p1000',
          number: 1000,
          name: 'メンバー 1000',
          tier: 'B',
          active: true,
        },
        {
          id: 'p1001',
          number: 1001,
          name: 'メンバー 1001',
          tier: 'A',
          active: true,
        },
        {
          id: 'p1002',
          number: 1002,
          name: 'Custom 1002',
          tier: 'C',
          active: true,
        },
        {
          id: 'p999999',
          number: 999_999,
          name: 'メンバー 999999',
          tier: 'B',
          active: true,
        },
      ],
      currentRoundIndex: 0,
    });

    const decoded = decodeSessionShare(encoded);

    expect(decoded?.players.map((p) => p.number)).toEqual([
      1000, 1001, 1002, 999_999,
    ]);
    expect(decoded?.players.map((p) => p.tier)).toEqual(['B', 'A', 'C', 'B']);

    expect(
      decodeSessionShare(
        encodeRawObject({
          ...validCompactBase,
          p: [1_000_000, 2, 3, 4],
        }),
      ),
    ).toBeNull();
    expect(
      decodeSessionShare(
        encodeRawObject({
          ...validCompactBase,
          p: ['1000000A', 2, 3, 4],
        }),
      ),
    ).toBeNull();
  });

  it('guards extractScoresFromRounds against prototype-pollution and non-canonical matchIds', () => {
    const tamperedRounds: Round[] = [
      {
        roundIndex: 0,
        matches: [
          {
            matchId: '__proto__',
            courtId: 'C1',
            teamA: { playerIds: ['p1', 'p2'] },
            teamB: { playerIds: ['p3', 'p4'] },
            score: { teamAScore: 21, teamBScore: 10, updatedAt: 100 },
          },
          {
            matchId: 'constructor',
            courtId: 'C2',
            teamA: { playerIds: ['p5', 'p6'] },
            teamB: { playerIds: ['p7', 'p8'] },
            score: { teamAScore: 21, teamBScore: 12, updatedAt: 100 },
          },
          {
            matchId: 'custom-id',
            courtId: 'C3',
            teamA: { playerIds: ['p1', 'p3'] },
            teamB: { playerIds: ['p2', 'p4'] },
            score: { teamAScore: 15, teamBScore: 21, updatedAt: 100 },
          },
          {
            matchId: 'r0-C4',
            courtId: 'C4',
            teamA: { playerIds: ['p1', 'p4'] },
            teamB: { playerIds: ['p2', 'p3'] },
            score: { teamAScore: 21, teamBScore: 18, updatedAt: 100 },
          },
        ],
        restingPlayerIds: [],
      },
    ];

    const extracted = extractScoresFromRounds(tamperedRounds);

    expect(Object.keys(extracted)).toEqual(['r0-C4']);
    expect(extracted).toEqual({ 'r0-C4': { a: 21, b: 18 } });
    expect(Object.prototype.hasOwnProperty.call(extracted, '__proto__')).toBe(
      false,
    );
    expect(({} as Record<string, unknown>)['a']).toBeUndefined();
  });
});
