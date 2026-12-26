import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Round } from '@/domain';
import { MIN_TARGET_ROUNDS } from '../playerValidation';
import {
  createDefaultPlayers,
  createInitialSessionState,
  getLockedRoundsCount,
  SESSION_STORAGE_KEY,
  useSessionStore,
} from '../sessionStore';
import {
  decodeSessionShare,
  encodeSessionShare,
  extractScoresFromRounds,
} from '../urlCodec';

describe('sessionStore persistence & sanitization', () => {
  beforeEach(() => {
    localStorage.clear();
    useSessionStore.setState({
      ...createInitialSessionState(),
    });
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('persists timerEnabled to localStorage, rejects non-prefix persisted courtIds, and pauses running timer when disabled', async () => {
    let fakeNow = 50_000;
    vi.spyOn(Date, 'now').mockImplementation(() => fakeNow);

    useSessionStore.getState().setTimerEnabled(true);
    useSessionStore.getState().resetTimer(10);
    useSessionStore.getState().startTimer();

    expect(useSessionStore.getState().timerEnabled).toBe(true);
    expect(useSessionStore.getState().timerRunning).toBe(true);

    fakeNow = 53_400;
    useSessionStore.getState().setTimerEnabled(false);

    expect(useSessionStore.getState().timerEnabled).toBe(false);
    expect(useSessionStore.getState().timerRunning).toBe(false);
    expect(useSessionStore.getState().timerEndsAt).toBeNull();
    expect(useSessionStore.getState().timerRemainingSeconds).toBe(7);

    useSessionStore.getState().setTimerEnabled(true);
    useSessionStore.getState().updateSetup({
      courtCount: 2,
      targetRounds: 6,
    });
    useSessionStore.getState().setRound(3);

    const match = useSessionStore.getState().rounds[0]?.matches[0];

    if (match) {
      useSessionStore.getState().recordMatchScore(0, match.matchId, 21, 17);
    }

    const rawStored = localStorage.getItem(SESSION_STORAGE_KEY);

    expect(rawStored).not.toBeNull();
    expect(rawStored).toContain('"version":0');
    expect(rawStored).toContain('"timerEnabled":true');

    useSessionStore.setState({
      ...createInitialSessionState(),
    });
    localStorage.setItem(SESSION_STORAGE_KEY, rawStored ?? '');

    await useSessionStore.persist.rehydrate();

    const rehydrated = useSessionStore.getState();

    expect(rehydrated.timerEnabled).toBe(true);
    expect(rehydrated.config.courtIds).toEqual(['C1', 'C2']);
    expect(rehydrated.currentRoundIndex).toBe(3);
    expect(rehydrated.rounds[0]?.matches[0]?.score?.teamAScore).toBe(21);

    useSessionStore.getState().resetSession();
    expect(useSessionStore.getState().timerEnabled).toBe(false);

    useSessionStore.setState({
      ...createInitialSessionState(),
    });
    localStorage.setItem(SESSION_STORAGE_KEY, '{corrupted-json');
    await useSessionStore.persist.rehydrate();

    expect(useSessionStore.getState().players).toHaveLength(8);

    localStorage.setItem(
      SESSION_STORAGE_KEY,
      JSON.stringify({
        version: 0,
        state: {
          config: {
            mode: 'doubles',
            courtIds: ['C2', 'C4'],
            targetRounds: 6,
            timerSeconds: 600,
            balanceTiers: false,
            seed: 1,
          },
          players: 'broken',
        },
      }),
    );
    await useSessionStore.persist.rehydrate();

    expect(useSessionStore.getState().timerEnabled).toBe(false);
    expect(useSessionStore.getState().config.mode).toBe('doubles');
    expect(useSessionStore.getState().config.courtIds).toEqual(['C1', 'C2']);
    expect(useSessionStore.getState().players).toHaveLength(8);
  });

  it('falls back to generateSchedule on mode mismatch in persisted rounds', async () => {
    const doublesRounds: Round[] = [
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
    ];

    localStorage.setItem(
      SESSION_STORAGE_KEY,
      JSON.stringify({
        version: 0,
        state: {
          players: [
            {
              id: 'p1',
              number: 1,
              name: 'メンバー 1',
              tier: 'B',
              active: true,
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
          config: {
            mode: 'singles',
            courtIds: ['C1'],
            targetRounds: 2,
            timerSeconds: 600,
            balanceTiers: false,
            seed: 1,
          },
          rounds: doublesRounds,
          currentRoundIndex: 0,
          highlightedPlayerId: null,
          timerRemainingSeconds: 600,
          nextPlayerSeq: 5,
          playedRoundIndices: [0],
        },
      }),
    );

    await useSessionStore.persist.rehydrate();

    const rehydrated = useSessionStore.getState();

    expect(rehydrated.config.mode).toBe('singles');
    expect(rehydrated.rounds).toHaveLength(2);
    expect(rehydrated.rounds[0]?.matches[0]?.teamA.playerIds).toHaveLength(1);
    expect(rehydrated.rounds[0]?.matches[0]?.teamB.playerIds).toHaveLength(1);
    expect(rehydrated.playedRoundIndices).toEqual([]);
  });

  it('persists and sanitizes nextPlayerSeq and playedRoundIndices without persisting transient timerEndsAt or backup', async () => {
    const firstMatch = useSessionStore.getState().rounds[0]?.matches[0];

    if (firstMatch) {
      useSessionStore
        .getState()
        .recordMatchScore(0, firstMatch.matchId, 21, 16);
    }

    useSessionStore.getState().addPlayer('Late Nine');
    useSessionStore.getState().removePlayer('p3');
    useSessionStore.getState().startTimer();

    const rawStored = localStorage.getItem(SESSION_STORAGE_KEY);

    expect(rawStored).not.toBeNull();
    expect(rawStored).toContain('"nextPlayerSeq":10');
    expect(rawStored).toContain('"playedRoundIndices":[0]');
    expect(rawStored).not.toContain('timerEndsAt');
    expect(rawStored).not.toContain('previousSessionBackup');

    const parsed = JSON.parse(rawStored ?? '{}') as {
      version: number;
      state: Record<string, unknown>;
    };
    parsed.state['nextPlayerSeq'] = 2;
    parsed.state['playedRoundIndices'] = [0, 99, -1, 0, 2];
    useSessionStore.setState({
      ...createInitialSessionState(),
    });
    localStorage.setItem(SESSION_STORAGE_KEY, JSON.stringify(parsed));
    await useSessionStore.persist.rehydrate();

    const rehydrated = useSessionStore.getState();

    // Must recover nextPlayerSeq >= max(9 from players, 3 from rounds) + 1 = 10
    expect(rehydrated.nextPlayerSeq).toBe(10);
    expect(rehydrated.playedRoundIndices).toEqual([0, 2]);
    expect(rehydrated.timerRunning).toBe(false);
    expect(rehydrated.timerEndsAt).toBeNull();
    expect(rehydrated.timerResetSeq).toBe(0);
    expect(rehydrated.previousSessionBackup).toBeNull();
  });

  it('computes getLockedRoundsCount and regenerates rounds when persisted players or rounds are invalid', async () => {
    const baseState = useSessionStore.getState();

    expect(getLockedRoundsCount(baseState.rounds, [])).toBe(0);
    expect(getLockedRoundsCount(baseState.rounds, [0, 2])).toBe(3);

    const matchR1 = baseState.rounds[1]?.matches[0];

    if (matchR1) {
      useSessionStore.getState().recordMatchScore(1, matchR1.matchId, 21, 15);
    }

    const afterScore = useSessionStore.getState();

    expect(
      getLockedRoundsCount(afterScore.rounds, afterScore.playedRoundIndices),
    ).toBe(2);

    // Invalid players (duplicate IDs) with valid-looking rounds must regenerate rounds
    localStorage.setItem(
      SESSION_STORAGE_KEY,
      JSON.stringify({
        version: 0,
        state: {
          players: [
            { id: 'p1', number: 1, name: 'Dup A', tier: 'B', active: true },
            { id: 'p1', number: 2, name: 'Dup B', tier: 'B', active: true },
          ],
          config: {
            mode: 'doubles',
            courtIds: ['C1'],
            targetRounds: 2,
            timerSeconds: 600,
            balanceTiers: false,
            seed: 1,
          },
          rounds: [
            {
              roundIndex: 0,
              matches: [
                {
                  matchId: 'r0-C1',
                  courtId: 'C1',
                  teamA: { playerIds: ['p99', 'p98'] },
                  teamB: { playerIds: ['p97', 'p96'] },
                },
              ],
              restingPlayerIds: [],
            },
          ],
          currentRoundIndex: 0,
          highlightedPlayerId: null,
          timerRemainingSeconds: 600,
          nextPlayerSeq: 5,
          playedRoundIndices: [0],
        },
      }),
    );

    await useSessionStore.persist.rehydrate();

    let rehydrated = useSessionStore.getState();

    expect(rehydrated.players).toHaveLength(8);
    expect(rehydrated.rounds).toHaveLength(2);
    expect(rehydrated.rounds[0]?.matches[0]?.teamA.playerIds).not.toContain(
      'p99',
    );
    expect(rehydrated.playedRoundIndices).toEqual([]);

    // Valid players + oversized restingPlayerIds in rounds must regenerate rounds
    const oversizedRest = Array.from({ length: 25 }, (_, idx) => `rest${idx}`);

    localStorage.setItem(
      SESSION_STORAGE_KEY,
      JSON.stringify({
        version: 0,
        state: {
          players: rehydrated.players.slice(0, 4),
          config: {
            mode: 'doubles',
            courtIds: ['C1'],
            targetRounds: 2,
            timerSeconds: 600,
            balanceTiers: false,
            seed: 1,
          },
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
              restingPlayerIds: oversizedRest,
            },
          ],
          currentRoundIndex: 0,
          highlightedPlayerId: null,
          timerRemainingSeconds: 600,
          nextPlayerSeq: 5,
          playedRoundIndices: [0],
        },
      }),
    );

    await useSessionStore.persist.rehydrate();
    rehydrated = useSessionStore.getState();

    expect(rehydrated.players).toHaveLength(4);
    expect(rehydrated.rounds).toHaveLength(2);
    expect(rehydrated.rounds[0]?.restingPlayerIds).toEqual([]);
    expect(rehydrated.playedRoundIndices).toEqual([]);
  });

  it('rejects persisted rounds containing empty matches arrays and regenerates safely', async () => {
    const validPlayers = createDefaultPlayers(4);

    localStorage.setItem(
      SESSION_STORAGE_KEY,
      JSON.stringify({
        version: 0,
        state: {
          players: validPlayers,
          config: {
            mode: 'doubles',
            courtIds: ['C1'],
            targetRounds: 2,
            timerSeconds: 600,
            balanceTiers: false,
            seed: 1,
          },
          rounds: [
            {
              roundIndex: 0,
              matches: [],
              restingPlayerIds: [],
            },
          ],
          currentRoundIndex: 0,
          highlightedPlayerId: null,
          timerRemainingSeconds: 600,
          nextPlayerSeq: 5,
          playedRoundIndices: [0],
        },
      }),
    );

    await useSessionStore.persist.rehydrate();

    const rehydrated = useSessionStore.getState();

    expect(rehydrated.rounds).toHaveLength(2);
    expect(rehydrated.rounds[0]?.matches.length).toBeGreaterThan(0);
    expect(rehydrated.playedRoundIndices).toEqual([]);
  });

  it('rehydrates player numbers above 999 intact and wraps allocation within 1..999_999', async () => {
    localStorage.setItem(
      SESSION_STORAGE_KEY,
      JSON.stringify({
        version: 0,
        state: {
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
              id: 'p999999',
              number: 999_999,
              name: 'メンバー 999999',
              tier: 'C',
              active: true,
            },
            {
              id: 'p2',
              number: 2,
              name: 'メンバー 2',
              tier: 'B',
              active: true,
            },
          ],
          config: {
            mode: 'doubles',
            courtIds: ['C1'],
            targetRounds: 2,
            timerSeconds: 600,
            balanceTiers: false,
            seed: 1,
          },
          rounds: [],
          currentRoundIndex: 0,
          highlightedPlayerId: null,
          timerRemainingSeconds: 600,
          nextPlayerSeq: 999_999,
          playedRoundIndices: [],
        },
      }),
    );

    await useSessionStore.persist.rehydrate();

    expect(useSessionStore.getState().players.map((p) => p.number)).toEqual([
      1000, 1001, 999_999, 2,
    ]);

    useSessionStore.getState().addPlayer('Wrapped Player', 'B');
    const added = useSessionStore.getState().players.at(-1);

    expect(added).toMatchObject({
      id: 'p1',
      number: 1,
      name: 'Wrapped Player',
    });
    expect(useSessionStore.getState().nextPlayerSeq).toBe(2);
  });

  it('rejects __proto__, duplicate/wrong-court, and cross-round matchIds in persisted rounds', async () => {
    const basePlayersJson = JSON.stringify(createDefaultPlayers(8));
    const baseConfigJson = JSON.stringify({
      mode: 'doubles',
      courtIds: ['C1', 'C2'],
      targetRounds: 2,
      timerSeconds: 600,
      balanceTiers: false,
      seed: 1,
    });

    const tamperedCases: readonly string[] = [
      // __proto__ matchId
      `{"version":0,"state":{"players":${basePlayersJson},"config":${baseConfigJson},"rounds":[{"roundIndex":0,"matches":[{"matchId":"__proto__","courtId":"C1","teamA":{"playerIds":["p1","p2"]},"teamB":{"playerIds":["p3","p4"]},"score":{"teamAScore":21,"teamBScore":11,"updatedAt":1}},{"matchId":"r0-C2","courtId":"C2","teamA":{"playerIds":["p5","p6"]},"teamB":{"playerIds":["p7","p8"]}}],"restingPlayerIds":[]},{"roundIndex":1,"matches":[{"matchId":"r1-C1","courtId":"C1","teamA":{"playerIds":["p1","p3"]},"teamB":{"playerIds":["p2","p4"]}},{"matchId":"r1-C2","courtId":"C2","teamA":{"playerIds":["p5","p7"]},"teamB":{"playerIds":["p6","p8"]}}],"restingPlayerIds":[]}],"currentRoundIndex":0,"highlightedPlayerId":null,"timerRemainingSeconds":600,"nextPlayerSeq":9,"playedRoundIndices":[0]}}`,
      // Duplicate matchId across C1 and C2 in round 0
      `{"version":0,"state":{"players":${basePlayersJson},"config":${baseConfigJson},"rounds":[{"roundIndex":0,"matches":[{"matchId":"r0-C1","courtId":"C1","teamA":{"playerIds":["p1","p2"]},"teamB":{"playerIds":["p3","p4"]}},{"matchId":"r0-C1","courtId":"C2","teamA":{"playerIds":["p5","p6"]},"teamB":{"playerIds":["p7","p8"]}}],"restingPlayerIds":[]},{"roundIndex":1,"matches":[{"matchId":"r1-C1","courtId":"C1","teamA":{"playerIds":["p1","p3"]},"teamB":{"playerIds":["p2","p4"]}},{"matchId":"r1-C2","courtId":"C2","teamA":{"playerIds":["p5","p7"]},"teamB":{"playerIds":["p6","p8"]}}],"restingPlayerIds":[]}],"currentRoundIndex":0,"highlightedPlayerId":null,"timerRemainingSeconds":600,"nextPlayerSeq":9,"playedRoundIndices":[0]}}`,
      // Cross-round matchId (r1-C1 inside roundIndex 0)
      `{"version":0,"state":{"players":${basePlayersJson},"config":${baseConfigJson},"rounds":[{"roundIndex":0,"matches":[{"matchId":"r1-C1","courtId":"C1","teamA":{"playerIds":["p1","p2"]},"teamB":{"playerIds":["p3","p4"]}},{"matchId":"r0-C2","courtId":"C2","teamA":{"playerIds":["p5","p6"]},"teamB":{"playerIds":["p7","p8"]}}],"restingPlayerIds":[]},{"roundIndex":1,"matches":[{"matchId":"r1-C1","courtId":"C1","teamA":{"playerIds":["p1","p3"]},"teamB":{"playerIds":["p2","p4"]}},{"matchId":"r1-C2","courtId":"C2","teamA":{"playerIds":["p5","p7"]},"teamB":{"playerIds":["p6","p8"]}}],"restingPlayerIds":[]}],"currentRoundIndex":0,"highlightedPlayerId":null,"timerRemainingSeconds":600,"nextPlayerSeq":9,"playedRoundIndices":[0]}}`,
    ];

    for (const rawJson of tamperedCases) {
      useSessionStore.setState({
        ...createInitialSessionState(),
      });
      localStorage.setItem(SESSION_STORAGE_KEY, rawJson);
      await useSessionStore.persist.rehydrate();

      const rehydrated = useSessionStore.getState();

      expect(rehydrated.rounds).toHaveLength(2);
      expect(rehydrated.rounds[0]?.matches.map((m) => m.matchId)).toEqual([
        'r0-C1',
        'r0-C2',
      ]);
      expect(rehydrated.rounds[1]?.matches.map((m) => m.matchId)).toEqual([
        'r1-C1',
        'r1-C2',
      ]);
      expect(rehydrated.playedRoundIndices).toEqual([]);
    }
  });

  it('clamps targetRounds >= 1 and keeps rounds.length synchronized with config.targetRounds across storage and share imports', async () => {
    useSessionStore.getState().updateSetup({ targetRounds: 0 });
    expect(useSessionStore.getState().config.targetRounds).toBe(
      MIN_TARGET_ROUNDS,
    );
    expect(useSessionStore.getState().rounds).toHaveLength(1);

    // Persisted targetRounds: 0 with empty rounds clamps to 1 and generates 1 round
    localStorage.setItem(
      SESSION_STORAGE_KEY,
      JSON.stringify({
        version: 0,
        state: {
          players: createDefaultPlayers(4),
          config: {
            mode: 'doubles',
            courtIds: ['C1'],
            targetRounds: 0,
            timerSeconds: 600,
            balanceTiers: false,
            seed: 1,
          },
          rounds: [],
          currentRoundIndex: 0,
          highlightedPlayerId: null,
          timerRemainingSeconds: 600,
          nextPlayerSeq: 5,
          playedRoundIndices: [],
        },
      }),
    );
    await useSessionStore.persist.rehydrate();

    expect(useSessionStore.getState().config.targetRounds).toBe(1);
    expect(useSessionStore.getState().rounds).toHaveLength(1);

    // Persisted rounds.length (1) < targetRounds (4) when effectiveCourts.length > 0 must regenerate 4 rounds
    localStorage.setItem(
      SESSION_STORAGE_KEY,
      JSON.stringify({
        version: 0,
        state: {
          players: createDefaultPlayers(4),
          config: {
            mode: 'doubles',
            courtIds: ['C1'],
            targetRounds: 4,
            timerSeconds: 600,
            balanceTiers: false,
            seed: 1,
          },
          rounds: [
            {
              roundIndex: 0,
              matches: [
                {
                  matchId: 'r0-C1',
                  courtId: 'C1',
                  teamA: { playerIds: ['p4', 'p3'] },
                  teamB: { playerIds: ['p2', 'p1'] },
                },
              ],
              restingPlayerIds: [],
            },
          ],
          currentRoundIndex: 0,
          highlightedPlayerId: null,
          timerRemainingSeconds: 600,
          nextPlayerSeq: 5,
          playedRoundIndices: [0],
        },
      }),
    );
    await useSessionStore.persist.rehydrate();

    expect(useSessionStore.getState().config.targetRounds).toBe(4);
    expect(useSessionStore.getState().rounds).toHaveLength(4);
    expect(useSessionStore.getState().playedRoundIndices).toEqual([]);

    // Shared snapshot with rounds.length (1) < targetRounds (3) and 4 active players regenerates 3 rounds
    const partialShareOk = useSessionStore.getState().importSharedSession({
      config: {
        mode: 'doubles',
        courtIds: ['C1'],
        targetRounds: 3,
        timerSeconds: 600,
        balanceTiers: false,
        seed: 1,
      },
      players: createDefaultPlayers(4),
      currentRoundIndex: 0,
      rounds: [
        {
          roundIndex: 0,
          matches: [
            {
              matchId: 'r0-C1',
              courtId: 'C1',
              teamA: { playerIds: ['p4', 'p3'] },
              teamB: { playerIds: ['p2', 'p1'] },
            },
          ],
          restingPlayerIds: [],
        },
      ],
    });

    expect(partialShareOk).toBe(true);
    expect(useSessionStore.getState().config.targetRounds).toBe(3);
    expect(useSessionStore.getState().rounds).toHaveLength(3);
  });

  it('rejects non-pN persisted player IDs and symmetrically round-trips deleted players after locked rounds via share and rehydrate', async () => {
    localStorage.setItem(
      SESSION_STORAGE_KEY,
      JSON.stringify({
        version: 0,
        state: {
          players: [
            { id: 'custom_1', number: 1, name: 'A', tier: 'B', active: true },
            { id: 'p2', number: 2, name: 'B', tier: 'B', active: true },
            { id: 'p3', number: 3, name: 'C', tier: 'B', active: true },
            { id: 'p4', number: 4, name: 'D', tier: 'B', active: true },
          ],
          config: {
            mode: 'doubles',
            courtIds: ['C1'],
            targetRounds: 2,
            timerSeconds: 600,
            balanceTiers: false,
            seed: 1,
          },
          rounds: [],
          currentRoundIndex: 0,
          highlightedPlayerId: null,
          timerRemainingSeconds: 600,
          nextPlayerSeq: 5,
          playedRoundIndices: [],
        },
      }),
    );
    await useSessionStore.persist.rehydrate();

    // Rejected non-pN ID falls back to default 8 canonical p1..p8 players
    expect(useSessionStore.getState().players).toHaveLength(8);
    expect(useSessionStore.getState().players[0]?.id).toBe('p1');

    useSessionStore.getState().resetSession();
    useSessionStore.getState().updateSetup({
      playerCount: 5,
      courtCount: 1,
      targetRounds: 3,
    });

    const r0Match = useSessionStore.getState().rounds[0]?.matches[0];
    const deletedId = r0Match?.teamA.playerIds[0] ?? 'p1';

    expect(r0Match).toBeDefined();

    if (r0Match) {
      useSessionStore.getState().recordMatchScore(0, r0Match.matchId, 21, 17);
    }

    useSessionStore.getState().removePlayer(deletedId);

    const stateAfterDelete = useSessionStore.getState();
    const lockedRound0 = stateAfterDelete.rounds[0];

    expect(stateAfterDelete.players.some((p) => p.id === deletedId)).toBe(
      false,
    );
    expect(lockedRound0?.matches[0]?.teamA.playerIds).toContain(deletedId);

    // 1. Storage persist.rehydrate() round-trip
    const persistedJson = localStorage.getItem(SESSION_STORAGE_KEY) ?? '';

    useSessionStore.setState({
      ...createInitialSessionState(),
    });
    localStorage.setItem(SESSION_STORAGE_KEY, persistedJson);
    await useSessionStore.persist.rehydrate();

    expect(useSessionStore.getState().rounds[0]).toEqual(lockedRound0);
    expect(useSessionStore.getState().playedRoundIndices).toEqual([0]);

    // 2. Share encode -> decode -> importSharedSession round-trip
    const encoded = encodeSessionShare({
      config: stateAfterDelete.config,
      players: stateAfterDelete.players,
      currentRoundIndex: 1,
      rounds: stateAfterDelete.rounds,
      scores: extractScoresFromRounds(stateAfterDelete.rounds),
    });
    const decoded = decodeSessionShare(encoded);

    expect(decoded).not.toBeNull();
    expect(decoded?.rounds?.[0]?.matches[0]?.teamA.playerIds).toContain(
      deletedId,
    );

    useSessionStore.getState().resetSession();
    expect(useSessionStore.getState().importSharedSession(encoded)).toBe(true);
    expect(
      useSessionStore.getState().rounds[0]?.matches[0]?.teamA.playerIds,
    ).toEqual(lockedRound0?.matches[0]?.teamA.playerIds);
    expect(
      useSessionStore.getState().rounds[0]?.matches[0]?.score?.teamAScore,
    ).toBe(21);
  });
});
