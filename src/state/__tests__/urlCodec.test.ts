import { describe, expect, it } from 'vitest';
import {
  generateSchedule,
  type Round,
  type SessionConfig,
  type SkillTier,
} from '@/domain';
import {
  MAX_PLAYER_NAME_LENGTH,
  truncatePlayerName,
} from '../playerValidation';
import { createDefaultPlayers } from '../sessionStore';
import {
  decodeSessionShare,
  encodeSessionShare,
  extractScoresFromRounds,
  MAX_SHARE_ENCODED_LENGTH,
  SHARE_WIRE_VERSION,
  type SharedPlayerSnapshot,
  type SharedSessionSnapshot,
} from '../urlCodec';

function encodeRawObject(payload: unknown): string {
  const bytes = new TextEncoder().encode(JSON.stringify(payload));
  let binary = '';

  for (const byte of bytes) {
    binary += String.fromCharCode(byte);
  }

  return btoa(binary)
    .replace(/\+/g, '-')
    .replace(/\//g, '_')
    .replace(/=+$/, '');
}

describe('urlCodec', () => {
  it('round-trips Japanese UTF-8 nicknames, court IDs, offsets, and scores safely', () => {
    const snapshot: SharedSessionSnapshot = {
      config: {
        mode: 'doubles',
        courtIds: ['C2', 'C1'],
        targetRounds: 10,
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
          joinedAtRound: 3,
          gamesOffset: 2,
        },
        {
          id: 'p4',
          number: 4,
          name: '田中 陽翔',
          active: true,
        },
      ],
      currentRoundIndex: 2,
      scores: {
        'r0-C1': { a: 21, b: 17 },
        'r1-C2': { a: 19, b: 21 },
      },
    };

    const encoded = encodeSessionShare(snapshot);

    expect(encoded).toMatch(/^[A-Za-z0-9_-]+$/);
    expect(encoded.length).toBeLessThanOrEqual(MAX_SHARE_ENCODED_LENGTH);

    const decoded = decodeSessionShare(encoded);

    expect(decoded).toEqual({
      config: {
        mode: 'doubles',
        courtIds: ['C1', 'C2'],
        targetRounds: 10,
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
          joinedAtRound: 3,
          gamesOffset: 2,
        },
        {
          id: 'p4',
          number: 4,
          name: '田中 陽翔',
          active: true,
        },
      ],
      currentRoundIndex: 2,
      scores: {
        'r0-C1': { a: 21, b: 17 },
        'r1-C2': { a: 19, b: 21 },
      },
    });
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

  it('returns null on malformed, corrupted, or oversized strings without throwing', () => {
    expect(decodeSessionShare('')).toBeNull();
    expect(decodeSessionShare('   ')).toBeNull();
    expect(decodeSessionShare('not-valid+base64/==')).toBeNull();
    expect(decodeSessionShare('abc')).toBeNull();
    expect(
      decodeSessionShare('A'.repeat(MAX_SHARE_ENCODED_LENGTH + 1)),
    ).toBeNull();

    // Non-UTF8 byte sequence (0xff)
    const badUtf8 = btoa('\xff\xfe').replace(/=+$/, '');

    expect(decodeSessionShare(badUtf8)).toBeNull();
  });

  it('rejects invalid versions, non-prefix courtIds, player shapes, and tampered score keys', () => {
    const base = {
      w: SHARE_WIRE_VERSION,
      c: [0, [1], 6, 600, 0, 1],
      p: [1, 2],
      i: 0,
    };

    expect(decodeSessionShare(encodeRawObject({ ...base, w: 2 }))).toBeNull();

    expect(
      decodeSessionShare(
        encodeRawObject({ ...base, c: [2, [1], 6, 600, 0, 1] }),
      ),
    ).toBeNull();

    expect(
      decodeSessionShare(
        encodeRawObject({ ...base, c: [0, [1], 6, 600, true, 1] }),
      ),
    ).toBeNull();

    expect(
      decodeSessionShare(
        encodeRawObject({ ...base, c: [0, [1, 9], 6, 600, 0, 1] }),
      ),
    ).toBeNull();

    expect(
      decodeSessionShare(
        encodeRawObject({ ...base, c: [0, [2, 4], 6, 600, 0, 1] }),
      ),
    ).toBeNull();

    expect(
      decodeSessionShare(
        encodeRawObject({ ...base, c: [0, [2, 1], 6, 600, 0, 1] }),
      ),
    ).toBeNull();

    expect(
      decodeSessionShare(
        encodeRawObject({ ...base, c: [0, [1, 1], 6, 600, 0, 1] }),
      ),
    ).toBeNull();

    expect(
      decodeSessionShare(
        encodeRawObject({ ...base, c: [0, [], 6, 600, 0, 1] }),
      ),
    ).toBeNull();

    expect(
      decodeSessionShare(encodeRawObject({ ...base, p: ['1B', 2] })),
    ).toBeNull();

    expect(
      decodeSessionShare(
        encodeRawObject({
          ...base,
          p: [['p1', 1.5, 'A', 'B', 1]],
        }),
      ),
    ).toBeNull();

    expect(
      decodeSessionShare(
        encodeRawObject({
          ...base,
          p: [['p1', 0, 'A', 'B', 1]],
        }),
      ),
    ).toBeNull();

    expect(
      decodeSessionShare(
        encodeRawObject({
          ...base,
          p: [
            ['p1', 1, 'A', 'B', 1],
            ['p1', 2, 'B', 'B', 1],
          ],
        }),
      ),
    ).toBeNull();

    expect(
      decodeSessionShare(
        encodeRawObject({
          ...base,
          p: [['p1', 1, 'A', 'B']],
        }),
      ),
    ).toBeNull();

    expect(
      decodeSessionShare(
        encodeRawObject({
          ...base,
          p: [['p1', 1, 'A', 'B', true]],
        }),
      ),
    ).toBeNull();

    expect(
      decodeSessionShare(
        encodeRawObject({
          ...base,
          p: [['p1', 1, '   ', 'B', 1]],
        }),
      ),
    ).toBeNull();

    expect(
      decodeSessionShare(
        encodeRawObject({
          ...base,
          p: [['p1', 1, 'A', 'S', 1]],
        }),
      ),
    ).toBeNull();

    expect(
      decodeSessionShare(
        encodeRawObject({
          ...base,
          p: Array.from({ length: 25 }, (_, idx) => idx + 1),
        }),
      ),
    ).toBeNull();

    expect(
      decodeSessionShare(
        encodeRawObject({
          ...base,
          s: { constructor: [21, 10] },
        }),
      ),
    ).toBeNull();

    expect(
      decodeSessionShare(
        encodeRawObject({
          ...base,
          s: { 'r0-C1': { a: 21, b: 10 } },
        }),
      ),
    ).toBeNull();

    expect(
      decodeSessionShare(
        encodeRawObject({
          ...base,
          s: { 'r0-C1': ['21', 10] },
        }),
      ),
    ).toBeNull();
  });

  it('clamps out-of-range numeric values cleanly', () => {
    const raw = {
      w: SHARE_WIRE_VERSION,
      c: [0, [1, 2], 999, -10, 0, -5],
      p: [['p1', 1, 'メンバー 1', '', 1, null, 500]],
      i: 99,
      s: {
        'r0-C2': [-3, 1500],
      },
    };

    const decoded = decodeSessionShare(encodeRawObject(raw));

    expect(decoded).toEqual({
      config: {
        mode: 'doubles',
        courtIds: ['C1', 'C2'],
        targetRounds: 40,
        timerSeconds: 0,
        balanceTiers: false,
        seed: 0,
      },
      players: [
        {
          id: 'p1',
          number: 1,
          name: 'メンバー 1',
          active: true,
          gamesOffset: 100,
        },
      ],
      currentRoundIndex: 39,
      scores: {
        'r0-C2': { a: 0, b: 999 },
      },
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

  const validCompactBase = {
    w: SHARE_WIRE_VERSION,
    c: [0, [1], 2, 600, 0, 1],
    p: [1, 2, 3, 4],
    i: 0,
  };

  const oversizedRest = Array.from({ length: 25 }, (_, idx) => `p${idx + 10}`);

  it.each<readonly [string, unknown]>([
    ['compact: unsupported wire version', { ...validCompactBase, w: 3 }],
    ['compact: unknown top-level key', { ...validCompactBase, extra: 1 }],
    [
      'uncompressed object payload without compact envelope',
      {
        config: {
          mode: 'doubles',
          courtIds: ['C1'],
          targetRounds: 2,
          timerSeconds: 600,
          balanceTiers: false,
          seed: 1,
        },
        players: [{ id: 'p1', number: 1, name: 'メンバー 1', active: true }],
        currentRoundIndex: 0,
      },
    ],
    [
      'compact: missing players field',
      { w: SHARE_WIRE_VERSION, c: validCompactBase.c, i: 0 },
    ],
    [
      'compact: duplicate intra-round player in match string',
      { ...validCompactBase, r: ['10012'] },
    ],
    [
      'compact: duplicate intra-round player across match and rest',
      { ...validCompactBase, r: [[[[1, [0, 1], [2, 3]]], [0]]] },
    ],
    [
      'compact: invalid court ID in match string',
      { ...validCompactBase, r: ['90123'] },
    ],
    [
      'compact: duplicate court ID in round tuple',
      {
        ...validCompactBase,
        r: [
          [
            [
              [1, [0, 1], [2, 3]],
              [1, [0, 1], [2, 3]],
            ],
            [],
          ],
        ],
      },
    ],
    [
      'compact: mismatched doubles team size',
      { ...validCompactBase, r: [[[[1, [0], [2, 3]]], []]] },
    ],
    [
      'compact: 3-element round tuple with trailing roundIndex',
      { ...validCompactBase, r: [[[[1, [0, 1], [2, 3]]], [], 0]] },
    ],
    [
      'compact: out-of-range player index in tuple match',
      { ...validCompactBase, r: [[[[1, [0, 1], [2, 9]]], []]] },
    ],
    [
      'compact: out-of-range player index in match string',
      { ...validCompactBase, r: ['10129'] },
    ],
    [
      'compact: oversized restingPlayerIds in string-rest round',
      { ...validCompactBase, r: [['10123', oversizedRest]] },
    ],
    [
      'compact: oversized restingPlayerIds in tuple round',
      { ...validCompactBase, r: [[[[1, [0, 1], [2, 3]]], oversizedRest]] },
    ],
    [
      'compact: 4-element match tuple with custom matchId',
      { ...validCompactBase, r: [[[[1, [0, 1], [2, 3], 'r0-C1']], []]] },
    ],
    ['compact: empty match string', { ...validCompactBase, r: [''] }],
    ['compact: empty matches tuple', { ...validCompactBase, r: [[[], []]] }],
    [
      'compact: rounds length exceeding targetRounds',
      { ...validCompactBase, r: ['10123', '10213', '10312'] },
    ],
    [
      'compact: duplicate player number',
      { ...validCompactBase, p: [1, ['p2', 1, 'B', 'B', 1], 3, 4] },
    ],
    [
      'compact: non-canonical player ID',
      { ...validCompactBase, p: [['custom_2', 2, 'B', 'B', 1], 1, 3, 4] },
    ],
    [
      'compact: invalid player ID characters',
      { ...validCompactBase, p: [['bad id!', 1, 'A', 'B', 1], 2, 3, 4] },
    ],
    [
      'compact: spoofed unreferenced match player ID',
      { ...validCompactBase, r: [[[[1, [0, 'ghost_99'], [2, 3]]], []]] },
    ],
    [
      'compact: spoofed unreferenced resting player ID in string-rest round',
      { ...validCompactBase, r: [['10123', ['ghost_99']]] },
    ],
    [
      'compact: spoofed unreferenced resting player ID in tuple round',
      { ...validCompactBase, r: [[[[1, [0, 1], [2, 3]]], ['ghost_99']]] },
    ],
  ])('rejects malformed share payload (%s)', (_label, payload) => {
    expect(decodeSessionShare(encodeRawObject(payload))).toBeNull();
  });

  it('rejects prototype-pollution keys in compact share payloads', () => {
    // Encode raw JSON so __proto__ remains an own key on the parsed object.
    const protoBytes = new TextEncoder().encode(
      '{"w":1,"c":[0,[1],2,600,0,1],"p":[1,2,3,4],"i":0,"s":{"__proto__":[21,15]}}',
    );
    let protoBin = '';

    for (const byte of protoBytes) {
      protoBin += String.fromCharCode(byte);
    }

    const protoEncoded = btoa(protoBin)
      .replace(/\+/g, '-')
      .replace(/\//g, '_')
      .replace(/=+$/, '');

    expect(decodeSessionShare(protoEncoded)).toBeNull();
  });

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
    expect(Object.keys(decodedStandalone?.scores ?? {})).toHaveLength(240);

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
      ['p5', 4],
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

    // Raw compact decode also clamps joinedAtRound to config.targetRounds
    const rawClampedJoin = decodeSessionShare(
      encodeRawObject({
        w: SHARE_WIRE_VERSION,
        c: [0, [1], 4, 600, 0, 1],
        p: [['p1', 1, 'Late', 'B', 1, 25, 3], 2, 3, 4],
        i: 0,
      }),
    );

    expect(rawClampedJoin?.players[0]?.joinedAtRound).toBe(4);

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
