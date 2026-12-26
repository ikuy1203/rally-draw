import { describe, expect, it } from 'vitest';
import {
  type CourtId,
  type MatchScore,
  MAX_PLAYERS,
  type Round,
  type SessionConfig,
  type SkillTier,
} from '@/domain';
import {
  MAX_PLAYER_NAME_LENGTH,
  MAX_PLAYER_NUMBER,
  truncatePlayerName,
} from '../playerValidation';
import { createDefaultPlayers } from '../sessionStore';
import {
  decodeSessionShare,
  encodeSessionShare,
  SHARE_WIRE_VERSION,
  type SharedPlayerSnapshot,
  type SharedSessionSnapshot,
} from '../urlCodec';
import {
  decodeRawWire,
  encodeRawObject,
  validCompactBase,
} from './urlCodecTestHelpers';

describe('urlCodec snapshot normalization', () => {
  it('strips bidi and control characters from player names while preserving Japanese text and emoji', () => {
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
          id: 'p1',
          number: 1,
          name: '\u202e高橋 美咲\u0007 🏸\n\u2066',
          tier: 'A',
          active: true,
        },
        {
          id: 'p2',
          number: 2,
          name: '\u0000\u200f佐藤\u007f 健太\u009f',
          tier: 'B',
          active: true,
        },
        {
          id: 'p3',
          number: 3,
          name: '\u202e\u0007\n',
          tier: 'B',
          active: true,
        },
      ],
      currentRoundIndex: 0,
    });

    const decoded = decodeSessionShare(encoded);

    expect(decoded?.players.map((p) => p.name)).toEqual([
      '高橋 美咲 🏸',
      '佐藤 健太',
      'メンバー 3',
    ]);

    const rawCompactDecoded = decodeSessionShare(
      encodeRawObject({
        ...validCompactBase,
        p: [['p1', 1, '\u061c田中\u200e 陽翔 🏸\u2069', 'B', 1]],
      }),
    );

    expect(rawCompactDecoded?.players[0]?.name).toBe('田中 陽翔 🏸');

    expect(
      decodeSessionShare(
        encodeRawObject({
          ...validCompactBase,
          p: [['p1', 1, '\u202e\u0000', 'B', 1]],
        }),
      ),
    ).toBeNull();
  });

  it('clamps targetRounds <= 0 to 1 and normalizes standalone encodeSessionShare inputs so they decode cleanly', () => {
    const rawZeroRounds = decodeSessionShare(
      encodeRawObject({
        w: SHARE_WIRE_VERSION,
        c: [0, [1], 0, 600, 0, 1],
        p: [1, 2, 3, 4],
        i: 5,
      }),
    );

    expect(rawZeroRounds?.config.targetRounds).toBe(1);
    expect(rawZeroRounds?.currentRoundIndex).toBe(0);

    const manyScores: Record<string, { a: number; b: number }> = {};

    for (let idx = 0; idx < 260; idx += 1) {
      const roundIdx = Math.floor(idx / 6);
      const courtNum = (idx % 6) + 1;
      manyScores[`r${roundIdx}-C${courtNum}`] = { a: 21, b: 15 };
    }

    const encodedStandalone = encodeSessionShare({
      config: {
        mode: 'doubles',
        courtIds: ['C3', 'C5'],
        targetRounds: 0,
        timerSeconds: 600,
        balanceTiers: false,
        seed: 1,
      },
      players: [
        { id: 'custom-a', number: 1, name: 'メンバー 1', active: true },
        { id: 'p2', number: 2, name: 'メンバー 2', active: true },
        { id: 'p3', number: 3, name: 'メンバー 3', active: true },
        { id: 'p4', number: 4, name: 'メンバー 4', active: true },
      ],
      currentRoundIndex: 3,
      rounds: [
        {
          roundIndex: 0,
          matches: [],
          restingPlayerIds: [],
        },
      ],
      scores: manyScores,
    });

    const decodedStandalone = decodeSessionShare(encodedStandalone);

    expect(decodedStandalone).not.toBeNull();
    expect(decodedStandalone?.config.courtIds).toEqual(['C1', 'C2']);
    expect(decodedStandalone?.config.targetRounds).toBe(1);
    expect(decodedStandalone?.currentRoundIndex).toBe(0);
    expect(decodedStandalone?.players[0]?.id).toBe('p1');
    expect(decodedStandalone?.rounds).toBeUndefined();
    expect(decodedStandalone?.scores).toBeUndefined();

    // Seed-only shares (rounds: undefined) keep up to 240 scores
    const encodedSeedOnlyScores = encodeSessionShare({
      config: {
        mode: 'doubles',
        courtIds: ['C1', 'C2'],
        targetRounds: 40,
        timerSeconds: 600,
        balanceTiers: false,
        seed: 1,
      },
      players: createDefaultPlayers(4),
      currentRoundIndex: 0,
      scores: manyScores,
    });
    const decodedSeedOnlyScores = decodeSessionShare(encodedSeedOnlyScores);

    expect(Object.keys(decodedSeedOnlyScores?.scores ?? {})).toHaveLength(240);

    const encodedEmptyCourts = encodeSessionShare({
      config: {
        mode: 'singles',
        courtIds: [],
        targetRounds: -3,
        timerSeconds: 300,
        balanceTiers: false,
        seed: 1,
      },
      players: [
        { id: 'p1', number: 1, name: 'メンバー 1', active: true },
        { id: 'p2', number: 2, name: 'メンバー 2', active: true },
      ],
      currentRoundIndex: 0,
    });

    const decodedEmptyCourts = decodeSessionShare(encodedEmptyCourts);

    expect(decodedEmptyCourts?.config.courtIds).toEqual(['C1']);
    expect(decodedEmptyCourts?.config.targetRounds).toBe(1);
  });

  it('remaps non-canonical player IDs across rounds, deduplicates colliding post-clamp numbers/IDs, clamps joinedAtRound to targetRounds, and drops invalid rounds without extracting embedded scores', () => {
    const encodedRemapped = encodeSessionShare({
      config: {
        mode: 'doubles',
        courtIds: ['C1'],
        targetRounds: 2,
        timerSeconds: 600,
        balanceTiers: false,
        seed: 7,
      },
      players: [
        {
          id: 'p2',
          number: -5,
          name: 'Alpha',
          tier: 'A',
          active: true,
        },
        {
          id: 'beta-id',
          number: 0,
          name: 'Beta',
          tier: 'INVALID' as unknown as SkillTier,
          active: true,
          joinedAtRound: 99,
          gamesOffset: 2,
        },
        {
          id: 'gamma-id',
          number: 999_999,
          name: 'Gamma',
          tier: 'B',
          active: true,
        },
        {
          id: 'delta-id',
          number: 1_500_000,
          name: 'Delta',
          tier: 'C',
          active: true,
        },
        {
          id: 'p2',
          number: 2,
          name: 'Epsilon',
          tier: 'B',
          active: true,
        },
      ],
      currentRoundIndex: 1,
      rounds: [
        {
          roundIndex: 0,
          matches: [
            {
              matchId: 'custom-m0',
              courtId: 'C1',
              teamA: { playerIds: ['p2', 'beta-id'] },
              teamB: { playerIds: ['gamma-id', 'delta-id'] },
              score: { teamAScore: 21, teamBScore: 18, updatedAt: 10 },
            },
          ],
          restingPlayerIds: ['p5'],
        },
        {
          roundIndex: 1,
          matches: [
            {
              matchId: 'custom-m1',
              courtId: 'C1',
              teamA: { playerIds: ['p2', 'gamma-id'] },
              teamB: { playerIds: ['beta-id', 'p5'] },
            },
          ],
          restingPlayerIds: ['delta-id'],
        },
      ],
    });

    const decodedRemapped = decodeSessionShare(encodedRemapped);

    expect(decodedRemapped).not.toBeNull();
    expect(decodedRemapped?.players.map((p) => [p.id, p.number])).toEqual([
      ['p2', 1],
      ['p3', 2],
      ['p999999', 999_999],
      ['p4', 3],
      ['p6', 4],
    ]);
    expect(decodedRemapped?.players[1]?.tier).toBeUndefined();
    expect(decodedRemapped?.players[1]?.joinedAtRound).toBe(2);
    expect(decodedRemapped?.rounds?.[0]?.matches[0]?.teamA.playerIds).toEqual([
      'p2',
      'p3',
    ]);
    expect(decodedRemapped?.rounds?.[0]?.matches[0]?.teamB.playerIds).toEqual([
      'p999999',
      'p4',
    ]);
    expect(decodedRemapped?.rounds?.[0]?.restingPlayerIds).toEqual(['p5']);
    expect(decodedRemapped?.rounds?.[1]?.restingPlayerIds).toEqual(['p4']);
    expect(decodedRemapped?.scores).toEqual({ 'r0-C1': { a: 21, b: 18 } });

    // Raw compact decode clamps joinedAtRound to config.targetRounds when r is present
    const rawClampedJoin = decodeSessionShare(
      encodeRawObject({
        w: SHARE_WIRE_VERSION,
        c: [0, [1], 4, 600, 0, 1],
        p: [['p1', 1, 'Late', 'B', 1, 25, 3], 2, 3, 4],
        i: 0,
        r: ['10123'],
      }),
    );

    expect(rawClampedJoin?.players[0]?.joinedAtRound).toBe(4);
    expect(rawClampedJoin?.players[0]?.gamesOffset).toBe(3);

    // Raw compact decode without r strips joinedAtRound and gamesOffset
    const rawSeedOnlyJoin = decodeSessionShare(
      encodeRawObject({
        w: SHARE_WIRE_VERSION,
        c: [0, [1], 4, 600, 0, 1],
        p: [['p1', 1, 'Late', 'B', 1, 25, 3], 2, 3, 4],
        i: 0,
      }),
    );

    expect(rawSeedOnlyJoin?.players[0]?.joinedAtRound).toBeUndefined();
    expect(rawSeedOnlyJoin?.players[0]?.gamesOffset).toBeUndefined();

    // Invalid rounds (wrong singles team size + embedded score) are dropped without failing decode or extracting invalid scores
    const encodedInvalidRounds = encodeSessionShare({
      config: {
        mode: 'singles',
        courtIds: ['C1'],
        targetRounds: 2,
        timerSeconds: 300,
        balanceTiers: false,
        seed: 1,
      },
      players: [
        { id: 'u1', number: 1, name: 'One', active: true },
        { id: 'u2', number: 2, name: 'Two', active: true },
      ],
      currentRoundIndex: 0,
      rounds: [
        {
          roundIndex: 0,
          matches: [
            {
              matchId: 'r0-C1',
              courtId: 'C1',
              teamA: { playerIds: ['u1', 'u2'] },
              teamB: { playerIds: ['p3', 'p4'] },
              score: { teamAScore: 21, teamBScore: 9, updatedAt: 10 },
            },
          ],
          restingPlayerIds: [],
        },
      ],
    });

    const decodedInvalidRounds = decodeSessionShare(encodedInvalidRounds);

    expect(decodedInvalidRounds).not.toBeNull();
    expect(decodedInvalidRounds?.rounds).toBeUndefined();
    expect(decodedInvalidRounds?.scores).toBeUndefined();
  });

  it('strips joinedAtRound, gamesOffset, and scores when encodeSessionShare drops invalid, incomplete, or empty explicit rounds', () => {
    const players4WithOffset: SharedPlayerSnapshot[] = [
      { id: 'p1', number: 1, name: 'メンバー 1', active: true },
      { id: 'p2', number: 2, name: 'メンバー 2', active: true },
      { id: 'p3', number: 3, name: 'メンバー 3', active: true },
      {
        id: 'p4',
        number: 4,
        name: 'Late Joiner',
        active: true,
        joinedAtRound: 2,
        gamesOffset: 5,
      },
    ];
    const validRound0: Round = {
      roundIndex: 0,
      matches: [
        {
          matchId: 'r0-C1',
          courtId: 'C1',
          teamA: { playerIds: ['p1', 'p2'] },
          teamB: { playerIds: ['p3', 'p4'] },
          score: { teamAScore: 21, teamBScore: 12, updatedAt: 100 },
        },
      ],
      restingPlayerIds: [],
    };
    const validRound1: Round = {
      roundIndex: 1,
      matches: [
        {
          matchId: 'r1-C1',
          courtId: 'C1',
          teamA: { playerIds: ['p1', 'p3'] },
          teamB: { playerIds: ['p2', 'p4'] },
          score: { teamAScore: 18, teamBScore: 21, updatedAt: 200 },
        },
      ],
      restingPlayerIds: [],
    };

    const invalidCases: readonly SharedSessionSnapshot[] = [
      // Empty matches in round
      {
        config: {
          mode: 'doubles',
          courtIds: ['C1'],
          targetRounds: 3,
          timerSeconds: 600,
          balanceTiers: false,
          seed: 1,
        },
        players: players4WithOffset,
        currentRoundIndex: 2,
        rounds: [{ roundIndex: 0, matches: [], restingPlayerIds: [] }],
        scores: { 'r0-C1': { a: 21, b: 10 } },
      },
      // Wrong team size for singles
      {
        config: {
          mode: 'singles',
          courtIds: ['C1'],
          targetRounds: 3,
          timerSeconds: 600,
          balanceTiers: false,
          seed: 1,
        },
        players: players4WithOffset,
        currentRoundIndex: 2,
        rounds: [validRound0],
        scores: { 'r0-C1': { a: 21, b: 15 } },
      },
      // Fewer rounds than targetRounds when playable courts > 0
      {
        config: {
          mode: 'doubles',
          courtIds: ['C1'],
          targetRounds: 3,
          timerSeconds: 600,
          balanceTiers: false,
          seed: 1,
        },
        players: players4WithOffset,
        currentRoundIndex: 2,
        rounds: [validRound0],
        scores: { 'r0-C1': { a: 21, b: 12 } },
      },
      // More rounds than targetRounds
      {
        config: {
          mode: 'doubles',
          courtIds: ['C1'],
          targetRounds: 1,
          timerSeconds: 600,
          balanceTiers: false,
          seed: 1,
        },
        players: players4WithOffset,
        currentRoundIndex: 1,
        rounds: [validRound0, validRound1],
        scores: { 'r0-C1': { a: 21, b: 12 }, 'r1-C1': { a: 18, b: 21 } },
      },
      // Explicit empty rounds with playable courts > 0
      {
        config: {
          mode: 'doubles',
          courtIds: ['C1'],
          targetRounds: 2,
          timerSeconds: 600,
          balanceTiers: false,
          seed: 1,
        },
        players: players4WithOffset,
        currentRoundIndex: 1,
        rounds: [],
        scores: { 'r0-C1': { a: 21, b: 11 } },
      },
      // Explicit empty rounds with playable courts === 0 (3 active doubles players)
      {
        config: {
          mode: 'doubles',
          courtIds: ['C1'],
          targetRounds: 2,
          timerSeconds: 600,
          balanceTiers: false,
          seed: 1,
        },
        players: players4WithOffset
          .slice(0, 3)
          .map((p, idx) =>
            idx === 2 ? { ...p, joinedAtRound: 1, gamesOffset: 2 } : p,
          ),
        currentRoundIndex: 1,
        rounds: [],
        scores: { 'r0-C1': { a: 21, b: 11 } },
      },
      // Explicit non-array rounds (null)
      {
        config: {
          mode: 'doubles',
          courtIds: ['C1'],
          targetRounds: 2,
          timerSeconds: 600,
          balanceTiers: false,
          seed: 1,
        },
        players: players4WithOffset,
        currentRoundIndex: 1,
        rounds: null as unknown as Round[],
        scores: { 'r0-C1': { a: 21, b: 11 } },
      },
    ];

    for (const snapshotCase of invalidCases) {
      const encoded = encodeSessionShare(snapshotCase);
      const wire = decodeRawWire(encoded);

      expect('r' in wire).toBe(false);
      expect('s' in wire).toBe(false);
      expect(wire['i']).toBe(0);

      const decoded = decodeSessionShare(encoded);

      expect(decoded).not.toBeNull();
      expect(decoded?.currentRoundIndex).toBe(0);
      expect(decoded?.rounds).toBeUndefined();
      expect(decoded?.scores).toBeUndefined();

      for (const player of decoded?.players ?? []) {
        expect(player.joinedAtRound).toBeUndefined();
        expect(player.gamesOffset).toBeUndefined();
        expect('joinedAtRound' in player).toBe(false);
        expect('gamesOffset' in player).toBe(false);
      }
    }
  });

  it('preserves locked rounds, scores, and join metadata when playable courts drop to zero', () => {
    const lockedRound: Round = {
      roundIndex: 0,
      matches: [
        {
          matchId: 'r0-C1',
          courtId: 'C1',
          teamA: { playerIds: ['p1', 'p2'] },
          teamB: { playerIds: ['p3', 'p4'] },
          score: { teamAScore: 21, teamBScore: 16, updatedAt: 500 },
        },
      ],
      restingPlayerIds: [],
    };
    const encoded = encodeSessionShare({
      config: {
        mode: 'doubles',
        courtIds: ['C1'],
        targetRounds: 5,
        timerSeconds: 600,
        balanceTiers: false,
        seed: 1,
      },
      players: [
        { id: 'p1', number: 1, name: 'メンバー 1', active: true },
        { id: 'p2', number: 2, name: 'メンバー 2', active: true },
        {
          id: 'p3',
          number: 3,
          name: 'メンバー 3',
          active: true,
          joinedAtRound: 1,
          gamesOffset: 1,
        },
      ],
      currentRoundIndex: 1,
      rounds: [lockedRound],
      scores: { 'r0-C1': { a: 21, b: 16 } },
    });

    const decoded = decodeSessionShare(encoded);

    expect(decoded).not.toBeNull();
    expect(decoded?.rounds).toHaveLength(1);
    expect(decoded?.rounds?.[0]?.matches[0]?.teamB.playerIds).toEqual([
      'p3',
      'p4',
    ]);
    expect(decoded?.scores).toEqual({ 'r0-C1': { a: 21, b: 16 } });
    expect(decoded?.players[2]?.joinedAtRound).toBe(1);
    expect(decoded?.players[2]?.gamesOffset).toBe(1);
  });

  it('pre-reserves canonical round historical pN IDs and kept player pN IDs before allocating fallback pN IDs', () => {
    const encoded = encodeSessionShare({
      config: {
        mode: 'doubles',
        courtIds: ['C1'],
        targetRounds: 1,
        timerSeconds: 600,
        balanceTiers: false,
        seed: 1,
      },
      players: [
        { id: 'non-canon-first', number: 2, name: 'First', active: true },
        { id: 'p2', number: 1, name: 'Kept P2', active: true },
        {
          id: 'non-canon-rest',
          number: 5,
          name: 'Rest Fallback',
          active: true,
        },
        {
          id: 'non-canon-match',
          number: 6,
          name: 'Match Fallback',
          active: true,
        },
      ],
      currentRoundIndex: 0,
      rounds: [
        {
          roundIndex: 0,
          matches: [
            {
              matchId: 'r0-C1',
              courtId: 'C1',
              teamA: { playerIds: ['non-canon-first', 'p2'] },
              teamB: { playerIds: ['non-canon-match', 'p6'] },
            },
          ],
          restingPlayerIds: ['p5', 'non-canon-rest'],
        },
      ],
    });

    const decoded = decodeSessionShare(encoded);

    expect(decoded).not.toBeNull();
    expect(decoded?.players.map((p) => p.id)).toEqual(['p3', 'p2', 'p7', 'p8']);
    expect(decoded?.rounds?.[0]?.matches[0]?.teamA.playerIds).toEqual([
      'p3',
      'p2',
    ]);
    expect(decoded?.rounds?.[0]?.matches[0]?.teamB.playerIds).toEqual([
      'p8',
      'p6',
    ]);
    expect(decoded?.rounds?.[0]?.restingPlayerIds).toEqual(['p5', 'p7']);
  });

  it('ignores non-record players entries before MAX_PLAYERS truncation without throwing', () => {
    const valid24Players: SharedPlayerSnapshot[] = Array.from(
      { length: MAX_PLAYERS },
      (_, idx) => ({
        id: `p${idx + 1}`,
        number: idx + 1,
        name: `メンバー ${idx + 1}`,
        tier: 'B',
        active: true,
      }),
    );

    const mixedPlayers = [
      null,
      undefined,
      42,
      'invalid-player',
      ['tuple'],
      valid24Players[0],
      valid24Players[1],
    ] as unknown as SharedPlayerSnapshot[];

    const encodedMixed = encodeSessionShare({
      config: {
        mode: 'singles',
        courtIds: ['C1'],
        targetRounds: 2,
        timerSeconds: 300,
        balanceTiers: false,
        seed: 1,
      },
      players: mixedPlayers,
      currentRoundIndex: 0,
    });
    const decodedMixed = decodeSessionShare(encodedMixed);

    expect(decodedMixed?.players.map((p) => p.id)).toEqual(['p1', 'p2']);

    // Non-record entries before valid players must not consume the MAX_PLAYERS budget
    const encodedPrefixedNull = encodeSessionShare({
      config: {
        mode: 'doubles',
        courtIds: ['C1'],
        targetRounds: 2,
        timerSeconds: 600,
        balanceTiers: false,
        seed: 1,
      },
      players: [null, ...valid24Players] as unknown as SharedPlayerSnapshot[],
      currentRoundIndex: 0,
    });
    const decodedPrefixedNull = decodeSessionShare(encodedPrefixedNull);

    expect(decodedPrefixedNull?.players).toHaveLength(MAX_PLAYERS);
    expect(decodedPrefixedNull?.players[23]?.id).toBe('p24');
  });

  it('does not reserve fallback IDs from dropped rounds so canonical numbers stay compact, while keeping 0-court historical reservations', () => {
    const basePlayers4: SharedPlayerSnapshot[] = [
      { id: 'p1', number: 1, name: 'メンバー 1', tier: 'B', active: true },
      {
        id: 'non-canon-2',
        number: 2,
        name: 'メンバー 2',
        tier: 'B',
        active: true,
      },
      { id: 'p3', number: 3, name: 'メンバー 3', tier: 'B', active: true },
      { id: 'p4', number: 4, name: 'メンバー 4', tier: 'B', active: true },
    ];
    const players25WithNonCanon2: SharedPlayerSnapshot[] = [
      ...basePlayers4,
      ...Array.from({ length: MAX_PLAYERS + 1 - 4 }, (_, idx) => ({
        id: `p${idx + 5}`,
        number: idx + 5,
        name: `メンバー ${idx + 5}`,
        tier: 'B' as const,
        active: true,
      })),
    ];

    const droppedRoundCases: readonly SharedSessionSnapshot[] = [
      // (a) Incomplete rounds with playable courts > 0
      {
        config: {
          mode: 'doubles',
          courtIds: ['C1'],
          targetRounds: 3,
          timerSeconds: 600,
          balanceTiers: false,
          seed: 1,
        },
        players: basePlayers4,
        currentRoundIndex: 0,
        rounds: [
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
        ],
        scores: { 'r0-C1': { a: 21, b: 10 } },
      },
      // (b) Invalid courtId in round 1 rolls back round 0 reservation of 'p2'
      {
        config: {
          mode: 'doubles',
          courtIds: ['C1'],
          targetRounds: 2,
          timerSeconds: 600,
          balanceTiers: false,
          seed: 1,
        },
        players: basePlayers4,
        currentRoundIndex: 0,
        rounds: [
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
                matchId: 'r1-C9',
                courtId: 'C9' as unknown as CourtId,
                teamA: { playerIds: ['p1', 'p3'] },
                teamB: { playerIds: ['p4', 'non-canon-2'] },
              },
            ],
            restingPlayerIds: [],
          },
        ],
        scores: { 'r0-C1': { a: 21, b: 10 } },
      },
      // (c) Duplicate courtId within a round (singles isolates court duplication from player duplication)
      {
        config: {
          mode: 'singles',
          courtIds: ['C1', 'C2'],
          targetRounds: 1,
          timerSeconds: 600,
          balanceTiers: false,
          seed: 1,
        },
        players: [
          ...basePlayers4,
          { id: 'p5', number: 5, name: 'メンバー 5', tier: 'B', active: true },
        ],
        currentRoundIndex: 0,
        rounds: [
          {
            roundIndex: 0,
            matches: [
              {
                matchId: 'r0-C1',
                courtId: 'C1',
                teamA: { playerIds: ['p1'] },
                teamB: { playerIds: ['p2'] },
              },
              {
                matchId: 'r0-C1-dup',
                courtId: 'C1',
                teamA: { playerIds: ['p3'] },
                teamB: { playerIds: ['p4'] },
              },
            ],
            restingPlayerIds: ['p5'],
          },
        ],
        scores: { 'r0-C1': { a: 21, b: 10 } },
      },
      // (d) Intra-round duplicate player ID
      {
        config: {
          mode: 'doubles',
          courtIds: ['C1'],
          targetRounds: 1,
          timerSeconds: 600,
          balanceTiers: false,
          seed: 1,
        },
        players: basePlayers4,
        currentRoundIndex: 0,
        rounds: [
          {
            roundIndex: 0,
            matches: [
              {
                matchId: 'r0-C1',
                courtId: 'C1',
                teamA: { playerIds: ['p1', 'p2'] },
                teamB: { playerIds: ['p3', 'p1'] },
              },
            ],
            restingPlayerIds: [],
          },
        ],
        scores: { 'r0-C1': { a: 21, b: 10 } },
      },
      // (e) Unknown non-canonical player ID
      {
        config: {
          mode: 'doubles',
          courtIds: ['C1'],
          targetRounds: 1,
          timerSeconds: 600,
          balanceTiers: false,
          seed: 1,
        },
        players: basePlayers4,
        currentRoundIndex: 0,
        rounds: [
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
            restingPlayerIds: ['unknown-ghost'],
          },
        ],
        scores: { 'r0-C1': { a: 21, b: 10 } },
      },
      // (f) Truncated 25th player reference
      {
        config: {
          mode: 'doubles',
          courtIds: ['C1'],
          targetRounds: 1,
          timerSeconds: 600,
          balanceTiers: false,
          seed: 1,
        },
        players: players25WithNonCanon2,
        currentRoundIndex: 0,
        rounds: [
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
            restingPlayerIds: ['p25'],
          },
        ],
        scores: { 'r0-C1': { a: 21, b: 10 } },
      },
    ];

    for (const droppedCase of droppedRoundCases) {
      const encoded = encodeSessionShare(droppedCase);
      const wire = decodeRawWire(encoded);

      expect('r' in wire).toBe(false);
      expect('s' in wire).toBe(false);
      expect((wire['p'] as unknown[])[1]).toBe(2);

      const decoded = decodeSessionShare(encoded);

      expect(decoded?.players[1]?.id).toBe('p2');
      expect(decoded?.rounds).toBeUndefined();
      expect(decoded?.scores).toBeUndefined();
    }

    // Counterpart: valid locked round with 0 playable courts still reserves historical p2
    const encodedZeroCourtValid = encodeSessionShare({
      config: {
        mode: 'doubles',
        courtIds: ['C1'],
        targetRounds: 5,
        timerSeconds: 600,
        balanceTiers: false,
        seed: 1,
      },
      players: basePlayers4.slice(0, 3),
      currentRoundIndex: 0,
      rounds: [
        {
          roundIndex: 0,
          matches: [
            {
              matchId: 'r0-C1',
              courtId: 'C1',
              teamA: { playerIds: ['p1', 'non-canon-2'] },
              teamB: { playerIds: ['p3', 'p2'] },
            },
          ],
          restingPlayerIds: [],
        },
      ],
    });
    const decodedZeroCourtValid = decodeSessionShare(encodedZeroCourtValid);

    expect(decodedZeroCourtValid?.rounds).toHaveLength(1);
    expect(decodedZeroCourtValid?.players.map((p) => p.id)).toEqual([
      'p1',
      'p4',
      'p3',
    ]);
    expect(
      decodedZeroCourtValid?.rounds?.[0]?.matches[0]?.teamA.playerIds,
    ).toEqual(['p1', 'p4']);
    expect(
      decodedZeroCourtValid?.rounds?.[0]?.matches[0]?.teamB.playerIds,
    ).toEqual(['p3', 'p2']);
  });

  it('wraps fallback pN IDs past MAX_PLAYER_NUMBER when round reserves p999999', () => {
    const encodedFreeP1 = encodeSessionShare({
      config: {
        mode: 'doubles',
        courtIds: ['C1'],
        targetRounds: 1,
        timerSeconds: 600,
        balanceTiers: false,
        seed: 1,
      },
      players: [
        { id: 'p2', number: 2, name: 'Two', active: true },
        { id: 'p3', number: 3, name: 'Three', active: true },
        { id: 'p4', number: 4, name: 'Four', active: true },
        {
          id: 'non-canon-max',
          number: MAX_PLAYER_NUMBER,
          name: 'Max Wrap',
          active: true,
        },
      ],
      currentRoundIndex: 0,
      rounds: [
        {
          roundIndex: 0,
          matches: [
            {
              matchId: 'r0-C1',
              courtId: 'C1',
              teamA: { playerIds: ['p2', 'non-canon-max'] },
              teamB: { playerIds: ['p3', 'p4'] },
            },
          ],
          restingPlayerIds: ['p999999'],
        },
      ],
    });
    const decodedFreeP1 = decodeSessionShare(encodedFreeP1);

    expect(decodedFreeP1?.players[3]?.id).toBe('p1');
    expect(decodedFreeP1?.rounds?.[0]?.matches[0]?.teamA.playerIds).toEqual([
      'p2',
      'p1',
    ]);
    expect(decodedFreeP1?.rounds?.[0]?.restingPlayerIds).toEqual(['p999999']);

    const encodedTakenP1 = encodeSessionShare({
      config: {
        mode: 'doubles',
        courtIds: ['C1'],
        targetRounds: 1,
        timerSeconds: 600,
        balanceTiers: false,
        seed: 1,
      },
      players: [
        { id: 'p1', number: 1, name: 'One', active: true },
        { id: 'p3', number: 3, name: 'Three', active: true },
        { id: 'p4', number: 4, name: 'Four', active: true },
        {
          id: 'non-canon-max',
          number: MAX_PLAYER_NUMBER,
          name: 'Max Wrap Skip',
          active: true,
        },
      ],
      currentRoundIndex: 0,
      rounds: [
        {
          roundIndex: 0,
          matches: [
            {
              matchId: 'r0-C1',
              courtId: 'C1',
              teamA: { playerIds: ['p1', 'non-canon-max'] },
              teamB: { playerIds: ['p3', 'p4'] },
            },
          ],
          restingPlayerIds: ['p999999'],
        },
      ],
    });
    const decodedTakenP1 = decodeSessionShare(encodedTakenP1);

    expect(decodedTakenP1?.players[3]?.id).toBe('p2');
    expect(decodedTakenP1?.rounds?.[0]?.matches[0]?.teamA.playerIds).toEqual([
      'p1',
      'p2',
    ]);
    expect(decodedTakenP1?.rounds?.[0]?.restingPlayerIds).toEqual(['p999999']);
  });

  it('drops rounds referencing truncated players beyond MAX_PLAYERS while preserving rounds referencing kept or historical players', () => {
    const players25Canonical: SharedPlayerSnapshot[] = Array.from(
      { length: MAX_PLAYERS + 1 },
      (_, idx) => ({
        id: `p${idx + 1}`,
        number: idx + 1,
        name: `メンバー ${idx + 1}`,
        active: true,
        ...(idx === 0 ? { joinedAtRound: 1, gamesOffset: 2 } : {}),
      }),
    );
    const config: SessionConfig = {
      mode: 'doubles',
      courtIds: ['C1'],
      targetRounds: 1,
      timerSeconds: 600,
      balanceTiers: false,
      seed: 1,
    };

    const truncatedRefRounds: readonly Round[] = [
      // Referenced in teamA
      {
        roundIndex: 0,
        matches: [
          {
            matchId: 'r0-C1',
            courtId: 'C1',
            teamA: { playerIds: ['p25', 'p1'] },
            teamB: { playerIds: ['p2', 'p3'] },
            score: { teamAScore: 21, teamBScore: 10, updatedAt: 10 },
          },
        ],
        restingPlayerIds: ['p4'],
      },
      // Referenced in teamB
      {
        roundIndex: 0,
        matches: [
          {
            matchId: 'r0-C1',
            courtId: 'C1',
            teamA: { playerIds: ['p1', 'p2'] },
            teamB: { playerIds: ['p3', 'p25'] },
            score: { teamAScore: 21, teamBScore: 10, updatedAt: 10 },
          },
        ],
        restingPlayerIds: ['p4'],
      },
      // Referenced in restingPlayerIds
      {
        roundIndex: 0,
        matches: [
          {
            matchId: 'r0-C1',
            courtId: 'C1',
            teamA: { playerIds: ['p1', 'p2'] },
            teamB: { playerIds: ['p3', 'p4'] },
            score: { teamAScore: 21, teamBScore: 10, updatedAt: 10 },
          },
        ],
        restingPlayerIds: ['p25'],
      },
    ];

    for (const badRound of truncatedRefRounds) {
      const decoded = decodeSessionShare(
        encodeSessionShare({
          config,
          players: players25Canonical,
          currentRoundIndex: 0,
          rounds: [badRound],
          scores: { 'r0-C1': { a: 21, b: 10 } },
        }),
      );

      expect(decoded?.players).toHaveLength(MAX_PLAYERS);
      expect(decoded?.rounds).toBeUndefined();
      expect(decoded?.scores).toBeUndefined();
      expect(decoded?.players[0]?.joinedAtRound).toBeUndefined();
      expect(decoded?.players[0]?.gamesOffset).toBeUndefined();
    }

    // Non-canonical truncated 25th player ID is also caught
    const players25NonCanonical: SharedPlayerSnapshot[] = [
      ...players25Canonical.slice(0, MAX_PLAYERS),
      {
        id: 'extra-25',
        number: 25,
        name: 'Extra 25',
        active: true,
      },
    ];
    const decodedNonCanonTruncated = decodeSessionShare(
      encodeSessionShare({
        config,
        players: players25NonCanonical,
        currentRoundIndex: 0,
        rounds: [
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
            restingPlayerIds: ['extra-25'],
          },
        ],
        scores: { 'r0-C1': { a: 15, b: 21 } },
      }),
    );

    expect(decodedNonCanonTruncated?.players).toHaveLength(MAX_PLAYERS);
    expect(decodedNonCanonTruncated?.rounds).toBeUndefined();
    expect(decodedNonCanonTruncated?.scores).toBeUndefined();

    // Truncated 25th player sharing id 'p1' with kept player conservatively drops rounds and resets index
    const players25DuplicateId: SharedPlayerSnapshot[] = [
      ...players25Canonical.slice(0, MAX_PLAYERS),
      {
        id: 'p1',
        number: 25,
        name: 'Duplicate 25',
        active: true,
      },
    ];
    const twoRoundKeptSnapshot: SharedSessionSnapshot = {
      config: { ...config, targetRounds: 2 },
      players: players25DuplicateId,
      currentRoundIndex: 1,
      rounds: [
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
            },
          ],
          restingPlayerIds: ['p5'],
        },
      ],
      scores: { 'r0-C1': { a: 21, b: 12 }, 'r1-C1': { a: 18, b: 21 } },
    };
    const encodedDupTruncated = encodeSessionShare(twoRoundKeptSnapshot);
    const wireDupTruncated = decodeRawWire(encodedDupTruncated);
    const decodedDupTruncated = decodeSessionShare(encodedDupTruncated);

    expect(wireDupTruncated['i']).toBe(0);
    expect('r' in wireDupTruncated).toBe(false);
    expect('s' in wireDupTruncated).toBe(false);
    expect(decodedDupTruncated?.players).toHaveLength(MAX_PLAYERS);
    expect(decodedDupTruncated?.currentRoundIndex).toBe(0);
    expect(decodedDupTruncated?.rounds).toBeUndefined();
    expect(decodedDupTruncated?.scores).toBeUndefined();
    expect(decodedDupTruncated?.players[0]?.joinedAtRound).toBeUndefined();
    expect(decodedDupTruncated?.players[0]?.gamesOffset).toBeUndefined();

    // Truncation-triggered drop with targetRounds: 2, currentRoundIndex: 1 resets currentRoundIndex to 0
    const encodedResetOnTrunc = encodeSessionShare({
      config: { ...config, targetRounds: 2 },
      players: players25Canonical,
      currentRoundIndex: 1,
      rounds: [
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
          restingPlayerIds: ['p5'],
        },
        {
          roundIndex: 1,
          matches: [
            {
              matchId: 'r1-C1',
              courtId: 'C1',
              teamA: { playerIds: ['p25', 'p1'] },
              teamB: { playerIds: ['p2', 'p3'] },
            },
          ],
          restingPlayerIds: ['p4'],
        },
      ],
      scores: { 'r0-C1': { a: 21, b: 14 } },
    });
    const wireResetOnTrunc = decodeRawWire(encodedResetOnTrunc);
    const decodedResetOnTrunc = decodeSessionShare(encodedResetOnTrunc);

    expect(wireResetOnTrunc['i']).toBe(0);
    expect('r' in wireResetOnTrunc).toBe(false);
    expect('s' in wireResetOnTrunc).toBe(false);
    expect(decodedResetOnTrunc?.currentRoundIndex).toBe(0);
    expect(decodedResetOnTrunc?.rounds).toBeUndefined();
    expect(decodedResetOnTrunc?.scores).toBeUndefined();
    expect(decodedResetOnTrunc?.players[0]?.joinedAtRound).toBeUndefined();
    expect(decodedResetOnTrunc?.players[0]?.gamesOffset).toBeUndefined();

    // Rounds referencing only kept players survive truncation via compact match-string encoding
    const encodedKeptOnly = encodeSessionShare({
      config,
      players: players25Canonical,
      currentRoundIndex: 0,
      rounds: [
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
          restingPlayerIds: ['p5'],
        },
      ],
      scores: { 'r0-C1': { a: 21, b: 14 } },
    });
    const wireKeptOnly = decodeRawWire(encodedKeptOnly);
    const decodedKeptOnly = decodeSessionShare(encodedKeptOnly);

    expect(wireKeptOnly['r']).toEqual([['10123', '4']]);
    expect(decodedKeptOnly?.players).toHaveLength(MAX_PLAYERS);
    expect(decodedKeptOnly?.rounds).toHaveLength(1);
    expect(decodedKeptOnly?.rounds?.[0]?.matches[0]?.teamA.playerIds).toEqual([
      'p1',
      'p2',
    ]);
    expect(decodedKeptOnly?.rounds?.[0]?.matches[0]?.teamB.playerIds).toEqual([
      'p3',
      'p4',
    ]);
    expect(decodedKeptOnly?.rounds?.[0]?.restingPlayerIds).toEqual(['p5']);
    expect(decodedKeptOnly?.scores).toEqual({ 'r0-C1': { a: 21, b: 14 } });
    expect(decodedKeptOnly?.players[0]?.joinedAtRound).toBe(1);
    expect(decodedKeptOnly?.players[0]?.gamesOffset).toBe(2);

    // Rounds referencing kept players and legitimately deleted historical p99 survive truncation via tuple encoding
    const encodedKeptAndHistorical = encodeSessionShare({
      config,
      players: players25Canonical,
      currentRoundIndex: 0,
      rounds: [
        {
          roundIndex: 0,
          matches: [
            {
              matchId: 'r0-C1',
              courtId: 'C1',
              teamA: { playerIds: ['p1', 'p2'] },
              teamB: { playerIds: ['p3', 'p99'] },
            },
          ],
          restingPlayerIds: ['p5'],
        },
      ],
      scores: { 'r0-C1': { a: 21, b: 14 } },
    });
    const wireKeptAndHistorical = decodeRawWire(encodedKeptAndHistorical);
    const decodedKeptAndHistorical = decodeSessionShare(
      encodedKeptAndHistorical,
    );

    expect(wireKeptAndHistorical['r']).toEqual([
      [[[1, [0, 1], [2, 'p99']]], [4]],
    ]);
    expect(decodedKeptAndHistorical?.players).toHaveLength(MAX_PLAYERS);
    expect(decodedKeptAndHistorical?.rounds).toHaveLength(1);
    expect(
      decodedKeptAndHistorical?.rounds?.[0]?.matches[0]?.teamA.playerIds,
    ).toEqual(['p1', 'p2']);
    expect(
      decodedKeptAndHistorical?.rounds?.[0]?.matches[0]?.teamB.playerIds,
    ).toEqual(['p3', 'p99']);
    expect(decodedKeptAndHistorical?.rounds?.[0]?.restingPlayerIds).toEqual([
      'p5',
    ]);
    expect(decodedKeptAndHistorical?.scores).toEqual({
      'r0-C1': { a: 21, b: 14 },
    });
    expect(decodedKeptAndHistorical?.players[0]?.joinedAtRound).toBe(1);
    expect(decodedKeptAndHistorical?.players[0]?.gamesOffset).toBe(2);
  });

  const asMalformedScore = (value: unknown): MatchScore => value as MatchScore;

  const malformedEmbeddedScorePlayers: SharedPlayerSnapshot[] = [
    {
      id: 'p1',
      number: 1,
      name: 'メンバー 1',
      active: true,
      joinedAtRound: 1,
      gamesOffset: 2,
    },
    { id: 'p2', number: 2, name: 'メンバー 2', active: true },
    { id: 'p3', number: 3, name: 'メンバー 3', active: true },
    { id: 'p4', number: 4, name: 'メンバー 4', active: true },
    { id: 'p5', number: 5, name: 'メンバー 5', active: true },
  ];

  it.each<readonly [string, unknown]>([
    ['null', null],
    ['string primitive', '21-15'],
    ['number primitive', 21],
    ['array', [21, 15]],
    ['empty object', {}],
    [
      'NaN teamAScore',
      { teamAScore: Number.NaN, teamBScore: 15, updatedAt: 1 },
    ],
    [
      'NaN teamBScore',
      { teamAScore: 21, teamBScore: Number.NaN, updatedAt: 1 },
    ],
    [
      '+Infinity teamAScore',
      { teamAScore: Number.POSITIVE_INFINITY, teamBScore: 15, updatedAt: 1 },
    ],
    [
      '-Infinity teamBScore',
      { teamAScore: 21, teamBScore: Number.NEGATIVE_INFINITY, updatedAt: 1 },
    ],
    ['string teamAScore', { teamAScore: '21', teamBScore: 15, updatedAt: 1 }],
    ['string teamBScore', { teamAScore: 21, teamBScore: '15', updatedAt: 1 }],
    ['null teamBScore', { teamAScore: 21, teamBScore: null, updatedAt: 1 }],
    ['missing teamAScore', { teamBScore: 15, updatedAt: 1 }],
    ['missing teamBScore', { teamAScore: 21, updatedAt: 1 }],
  ])(
    'ignores malformed embedded match.score (%s) on valid rounds without altering encoded output',
    (_label, malformedScore) => {
      const config: SessionConfig = {
        mode: 'doubles',
        courtIds: ['C1'],
        targetRounds: 2,
        timerSeconds: 600,
        balanceTiers: false,
        seed: 1,
      };
      const baseRound1: Round = {
        roundIndex: 1,
        matches: [
          {
            matchId: 'r1-C1',
            courtId: 'C1',
            teamA: { playerIds: ['p1', 'p3'] },
            teamB: { playerIds: ['p2', 'p5'] },
          },
        ],
        restingPlayerIds: ['p4'],
      };
      const controlEncoded = encodeSessionShare({
        config,
        players: malformedEmbeddedScorePlayers,
        currentRoundIndex: 1,
        rounds: [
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
            restingPlayerIds: ['p5'],
          },
          baseRound1,
        ],
      });
      const encoded = encodeSessionShare({
        config,
        players: malformedEmbeddedScorePlayers,
        currentRoundIndex: 1,
        rounds: [
          {
            roundIndex: 0,
            matches: [
              {
                matchId: 'r0-C1',
                courtId: 'C1',
                teamA: { playerIds: ['p1', 'p2'] },
                teamB: { playerIds: ['p3', 'p4'] },
                score: asMalformedScore(malformedScore),
              },
            ],
            restingPlayerIds: ['p5'],
          },
          baseRound1,
        ],
      });
      const wire = decodeRawWire(encoded);
      const decoded = decodeSessionShare(encoded);

      expect(encoded).toBe(controlEncoded);
      expect(wire['r']).toEqual(['10123', '10214']);
      expect('s' in wire).toBe(false);
      expect(decoded).not.toBeNull();
      expect(decoded?.currentRoundIndex).toBe(1);
      expect(decoded?.rounds).toHaveLength(2);
      expect(decoded?.rounds?.[0]?.matches[0]?.teamA.playerIds).toEqual([
        'p1',
        'p2',
      ]);
      expect(decoded?.rounds?.[0]?.matches[0]?.teamB.playerIds).toEqual([
        'p3',
        'p4',
      ]);
      expect(decoded?.rounds?.[0]?.restingPlayerIds).toEqual(['p5']);
      expect(decoded?.rounds?.[1]?.matches[0]?.teamA.playerIds).toEqual([
        'p1',
        'p3',
      ]);
      expect(decoded?.rounds?.[1]?.matches[0]?.teamB.playerIds).toEqual([
        'p2',
        'p5',
      ]);
      expect(decoded?.rounds?.[1]?.restingPlayerIds).toEqual(['p4']);
      expect(decoded?.scores).toBeUndefined();
      expect(decoded?.players[0]?.joinedAtRound).toBe(1);
      expect(decoded?.players[0]?.gamesOffset).toBe(2);
    },
  );

  it('preserves valid rounds, sibling embedded scores, and top-level scores alongside malformed embedded match scores', () => {
    const encodedMixed = encodeSessionShare({
      config: {
        mode: 'singles',
        courtIds: ['C1', 'C2'],
        targetRounds: 2,
        timerSeconds: 300,
        balanceTiers: false,
        seed: 3,
      },
      players: malformedEmbeddedScorePlayers,
      currentRoundIndex: 1,
      rounds: [
        {
          roundIndex: 0,
          matches: [
            {
              matchId: 'r0-C1',
              courtId: 'C1',
              teamA: { playerIds: ['p1'] },
              teamB: { playerIds: ['p2'] },
              score: asMalformedScore(null),
            },
            {
              matchId: 'r0-C2',
              courtId: 'C2',
              teamA: { playerIds: ['p3'] },
              teamB: { playerIds: ['p4'] },
              score: { teamAScore: 21, teamBScore: 17, updatedAt: 100 },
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
              teamA: { playerIds: ['p1'] },
              teamB: { playerIds: ['p3'] },
              // Malformed embedded score is ignored while top-level snapshot.scores['r1-C1'] survives
              score: asMalformedScore({
                teamAScore: Number.NaN,
                teamBScore: 12,
                updatedAt: 100,
              }),
            },
            {
              matchId: 'r1-C2',
              courtId: 'C2',
              teamA: { playerIds: ['p2'] },
              teamB: { playerIds: ['p5'] },
              score: asMalformedScore({
                teamAScore: 21,
                teamBScore: Number.POSITIVE_INFINITY,
                updatedAt: 100,
              }),
            },
          ],
          restingPlayerIds: ['p4'],
        },
      ],
      scores: {
        'r1-C1': { a: 19, b: 21 },
      },
    });
    const wireMixed = decodeRawWire(encodedMixed);
    const decodedMixed = decodeSessionShare(encodedMixed);

    expect(wireMixed['s']).toEqual({
      'r0-C2': [21, 17],
      'r1-C1': [19, 21],
    });
    expect(decodedMixed).not.toBeNull();
    expect(decodedMixed?.currentRoundIndex).toBe(1);
    expect(decodedMixed?.rounds).toHaveLength(2);
    expect(decodedMixed?.rounds?.[0]?.matches[0]?.teamA.playerIds).toEqual([
      'p1',
    ]);
    expect(decodedMixed?.rounds?.[0]?.matches[0]?.teamB.playerIds).toEqual([
      'p2',
    ]);
    expect(decodedMixed?.rounds?.[0]?.matches[1]?.teamA.playerIds).toEqual([
      'p3',
    ]);
    expect(decodedMixed?.rounds?.[0]?.matches[1]?.teamB.playerIds).toEqual([
      'p4',
    ]);
    expect(decodedMixed?.rounds?.[0]?.restingPlayerIds).toEqual(['p5']);
    expect(decodedMixed?.rounds?.[1]?.matches[0]?.teamA.playerIds).toEqual([
      'p1',
    ]);
    expect(decodedMixed?.rounds?.[1]?.matches[0]?.teamB.playerIds).toEqual([
      'p3',
    ]);
    expect(decodedMixed?.rounds?.[1]?.matches[1]?.teamA.playerIds).toEqual([
      'p2',
    ]);
    expect(decodedMixed?.rounds?.[1]?.matches[1]?.teamB.playerIds).toEqual([
      'p5',
    ]);
    expect(decodedMixed?.rounds?.[1]?.restingPlayerIds).toEqual(['p4']);
    expect(decodedMixed?.scores).toEqual({
      'r0-C2': { a: 21, b: 17 },
      'r1-C1': { a: 19, b: 21 },
    });
    expect(decodedMixed?.players[0]?.joinedAtRound).toBe(1);
    expect(decodedMixed?.players[0]?.gamesOffset).toBe(2);
  });

  it('truncates player names at 64 UTF-16 code units without leaving trailing lone high surrogates', () => {
    const splitEmojiName = `${'A'.repeat(MAX_PLAYER_NAME_LENGTH - 1)}🏸`;
    const intactEmojiName = `${'A'.repeat(MAX_PLAYER_NAME_LENGTH - 2)}🏸Z`;

    expect(splitEmojiName).toHaveLength(65);
    expect(intactEmojiName).toHaveLength(65);
    expect(truncatePlayerName(splitEmojiName)).toBe('A'.repeat(63));
    expect(truncatePlayerName(intactEmojiName)).toBe(`${'A'.repeat(62)}🏸`);

    const encoded = encodeSessionShare({
      config: {
        mode: 'singles',
        courtIds: ['C1'],
        targetRounds: 2,
        timerSeconds: 300,
        balanceTiers: false,
        seed: 1,
      },
      players: [
        { id: 'p1', number: 1, name: splitEmojiName, tier: 'B', active: true },
        { id: 'p2', number: 2, name: intactEmojiName, tier: 'B', active: true },
      ],
      currentRoundIndex: 0,
    });
    const decoded = decodeSessionShare(encoded);

    expect(decoded?.players[0]?.name).toBe('A'.repeat(63));
    expect(decoded?.players[0]?.name).not.toContain('\uFFFD');
    expect(decoded?.players[1]?.name).toBe(`${'A'.repeat(62)}🏸`);

    const rawDecoded = decodeSessionShare(
      encodeRawObject({
        w: SHARE_WIRE_VERSION,
        c: [1, [1], 2, 300, 0, 1],
        p: [
          ['p1', 1, splitEmojiName, 'B', 1],
          ['p2', 2, intactEmojiName, 'B', 1],
        ],
        i: 0,
      }),
    );

    expect(rawDecoded?.players[0]?.name).toBe('A'.repeat(63));
    expect(rawDecoded?.players[1]?.name).toBe(`${'A'.repeat(62)}🏸`);
  });
});
