import { describe, expect, it } from 'vitest';
import {
  decodeSessionShare,
  MAX_SHARE_ENCODED_LENGTH,
  SHARE_WIRE_VERSION,
} from '../urlCodec';
import { encodeRawObject, validCompactBase } from './urlCodecTestHelpers';

describe('urlCodec decode validation & security', () => {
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
    const rawWithRounds = {
      w: SHARE_WIRE_VERSION,
      c: [0, [1, 2], 999, -10, 0, -5],
      p: [['p1', 1, 'メンバー 1', '', 1, null, 500], 2, 3, 4],
      i: 99,
      r: ['10123'],
      s: {
        'r0-C2': [-3, 1500],
      },
    };

    const decodedWithRounds = decodeSessionShare(
      encodeRawObject(rawWithRounds),
    );

    expect(decodedWithRounds).toEqual({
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
        {
          id: 'p2',
          number: 2,
          name: 'メンバー 2',
          tier: 'B',
          active: true,
        },
        {
          id: 'p3',
          number: 3,
          name: 'メンバー 3',
          tier: 'B',
          active: true,
        },
        {
          id: 'p4',
          number: 4,
          name: 'メンバー 4',
          tier: 'B',
          active: true,
        },
      ],
      currentRoundIndex: 39,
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
      scores: {
        'r0-C2': { a: 0, b: 999 },
      },
    });

    const rawSeedOnly = {
      w: SHARE_WIRE_VERSION,
      c: [0, [1, 2], 999, -10, 0, -5],
      p: [['p1', 1, 'メンバー 1', '', 1, null, 500]],
      i: 99,
      s: {
        'r0-C2': [-3, 1500],
      },
    };

    const decodedSeedOnly = decodeSessionShare(encodeRawObject(rawSeedOnly));

    expect(decodedSeedOnly).toEqual({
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
        },
      ],
      currentRoundIndex: 39,
      scores: {
        'r0-C2': { a: 0, b: 999 },
      },
    });
    expect('gamesOffset' in (decodedSeedOnly?.players[0] ?? {})).toBe(false);
  });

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
    ['compact: empty rounds array', { ...validCompactBase, r: [] }],
    [
      'compact: empty rounds array with 0 playable courts',
      { ...validCompactBase, p: [1, 2, 3], r: [] },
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
});
