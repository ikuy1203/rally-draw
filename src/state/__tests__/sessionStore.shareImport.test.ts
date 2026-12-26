import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  calculatePlayerStats,
  evaluateFairness,
  MAX_PLAYERS,
  type Round,
} from '@/domain';
import { MAX_GAMES_OFFSET, MAX_SEED } from '../playerValidation';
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
  SHARE_WIRE_VERSION,
} from '../urlCodec';
import { encodeRawWire } from './sessionStoreTestHelpers';

describe('sessionStore share import & undo backup', () => {
  beforeEach(() => {
    localStorage.clear();
    useSessionStore.setState({
      ...createInitialSessionState(),
    });
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('imports shared URL snapshot with exact seed, scores, and Japanese names', () => {
    useSessionStore.getState().updateSetup({
      playerCount: 4,
      courtCount: 1,
      targetRounds: 3,
    });
    useSessionStore
      .getState()
      .updatePlayer('p1', { name: '佐藤 健太', tier: 'A' });
    useSessionStore.getState().setRound(2);

    const m0 = useSessionStore.getState().rounds[0]?.matches[0];

    expect(m0).toBeDefined();

    if (m0) {
      useSessionStore.getState().recordMatchScore(0, m0.matchId, 21, 14);
    }

    const source = useSessionStore.getState();
    const encoded = encodeSessionShare({
      config: source.config,
      players: source.players,
      currentRoundIndex: source.currentRoundIndex,
      scores: extractScoresFromRounds(source.rounds),
    });

    useSessionStore.getState().resetSession();

    expect(useSessionStore.getState().players).toHaveLength(8);

    const imported = useSessionStore.getState().importSharedSession(encoded);

    expect(imported).toBe(true);

    const restored = useSessionStore.getState();

    expect(restored.players).toHaveLength(4);
    expect(restored.players[0]?.name).toBe('佐藤 健太');
    expect(restored.players[0]?.tier).toBe('A');
    expect(restored.config.courtIds).toEqual(['C1']);
    expect(restored.currentRoundIndex).toBe(2);
    expect(restored.rounds[0]?.matches[0]?.score?.teamAScore).toBe(21);
    expect(restored.rounds[0]?.matches[0]?.score?.teamBScore).toBe(14);

    expect(
      useSessionStore.getState().importSharedSession('invalid-token!'),
    ).toBe(false);
  });

  it('restores exact shared rounds and supports undo backup via restorePreviousSession', () => {
    const customRounds: Round[] = [
      {
        roundIndex: 0,
        matches: [
          {
            matchId: 'r0-C1',
            courtId: 'C1',
            teamA: { playerIds: ['p4', 'p2'] },
            teamB: { playerIds: ['p3', 'p1'] },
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
            teamA: { playerIds: ['p1', 'p4'] },
            teamB: { playerIds: ['p2', 'p3'] },
          },
        ],
        restingPlayerIds: [],
      },
    ];

    const sharedEncoded = encodeSessionShare({
      config: {
        mode: 'doubles',
        courtIds: ['C1'],
        targetRounds: 2,
        timerSeconds: 300,
        balanceTiers: false,
        seed: 7,
      },
      players: [
        { id: 'p1', number: 1, name: 'Shared A', tier: 'A', active: true },
        { id: 'p2', number: 2, name: 'Shared B', tier: 'B', active: true },
        { id: 'p3', number: 3, name: 'Shared C', tier: 'C', active: true },
        { id: 'p4', number: 4, name: 'Shared D', tier: 'B', active: true },
      ],
      currentRoundIndex: 1,
      rounds: customRounds,
      scores: { 'r0-C1': { a: 21, b: 13 } },
    });

    // Importing into untouched tab leaves previousSessionBackup null
    expect(useSessionStore.getState().importSharedSession(sharedEncoded)).toBe(
      true,
    );
    expect(useSessionStore.getState().previousSessionBackup).toBeNull();
    expect(useSessionStore.getState().restorePreviousSession()).toBe(false);

    // Exact shared pairings must be preserved without regeneration
    const firstImport = useSessionStore.getState();

    expect(firstImport.rounds[0]?.matches[0]?.teamA.playerIds).toEqual([
      'p4',
      'p2',
    ]);
    expect(firstImport.rounds[0]?.matches[0]?.score?.teamAScore).toBe(21);
    expect(firstImport.rounds[1]?.matches[0]?.teamA.playerIds).toEqual([
      'p1',
      'p4',
    ]);
    expect(firstImport.playedRoundIndices).toEqual([0]);

    useSessionStore.getState().resetSession();
    useSessionStore.getState().updatePlayer('p1', { name: 'Local Captain' });
    const localMatch = useSessionStore.getState().rounds[0]?.matches[0];

    if (localMatch) {
      useSessionStore
        .getState()
        .recordMatchScore(0, localMatch.matchId, 21, 18);
    }

    useSessionStore.getState().setRound(2);

    const localSnapshotBefore = {
      players: useSessionStore.getState().players,
      rounds: useSessionStore.getState().rounds,
      currentRoundIndex: useSessionStore.getState().currentRoundIndex,
    };

    expect(useSessionStore.getState().importSharedSession(sharedEncoded)).toBe(
      true,
    );
    expect(useSessionStore.getState().players[0]?.name).toBe('Shared A');
    expect(useSessionStore.getState().previousSessionBackup).not.toBeNull();

    expect(useSessionStore.getState().restorePreviousSession()).toBe(true);
    const restored = useSessionStore.getState();

    expect(restored.players).toEqual(localSnapshotBefore.players);
    expect(restored.rounds).toEqual(localSnapshotBefore.rounds);
    expect(restored.currentRoundIndex).toBe(2);
    expect(restored.previousSessionBackup).toBeNull();
    expect(restored.timerRunning).toBe(false);
    expect(restored.timerEndsAt).toBeNull();
    expect(useSessionStore.getState().restorePreviousSession()).toBe(false);

    // Locked/historical C2 round is preserved with its score even if current config.courtIds was reduced to ['C1']
    const historicalC2Rounds: Round[] = [
      {
        roundIndex: 0,
        matches: [
          {
            matchId: 'r0-C2',
            courtId: 'C2',
            teamA: { playerIds: ['p4', 'p2'] },
            teamB: { playerIds: ['p3', 'p1'] },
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

    const reducedCourtsOk = useSessionStore.getState().importSharedSession({
      config: {
        mode: 'doubles',
        courtIds: ['C1'],
        targetRounds: 2,
        timerSeconds: 600,
        balanceTiers: false,
        seed: 1,
      },
      players: [
        { id: 'p1', number: 1, name: 'メンバー 1', tier: 'B', active: true },
        { id: 'p2', number: 2, name: 'メンバー 2', tier: 'B', active: true },
        { id: 'p3', number: 3, name: 'メンバー 3', tier: 'B', active: true },
        { id: 'p4', number: 4, name: 'メンバー 4', tier: 'B', active: true },
      ],
      currentRoundIndex: 1,
      rounds: historicalC2Rounds,
      scores: { 'r0-C2': { a: 21, b: 13 } },
    });

    expect(reducedCourtsOk).toBe(true);
    expect(useSessionStore.getState().config.courtIds).toEqual(['C1']);
    expect(useSessionStore.getState().rounds[0]?.matches[0]?.courtId).toBe(
      'C2',
    );
    expect(
      useSessionStore.getState().rounds[0]?.matches[0]?.teamA.playerIds,
    ).toEqual(['p4', 'p2']);
    expect(
      useSessionStore.getState().rounds[0]?.matches[0]?.score?.teamAScore,
    ).toBe(21);
    expect(
      useSessionStore.getState().rounds[0]?.matches[0]?.score?.teamBScore,
    ).toBe(13);
    expect(useSessionStore.getState().rounds[1]?.matches[0]?.courtId).toBe(
      'C1',
    );
  });

  it('locks rounds 0..currentRoundIndex-1 when importing an unscored shared session', () => {
    const source = useSessionStore.getState();
    const encoded = encodeSessionShare({
      config: source.config,
      players: source.players,
      currentRoundIndex: 3,
      rounds: source.rounds,
    });

    useSessionStore.getState().resetSession();
    expect(useSessionStore.getState().importSharedSession(encoded)).toBe(true);

    const imported = useSessionStore.getState();

    expect(imported.currentRoundIndex).toBe(3);
    expect(imported.playedRoundIndices).toEqual([0, 1, 2]);
    expect(
      getLockedRoundsCount(imported.rounds, imported.playedRoundIndices),
    ).toBe(3);

    const lockedRoundsBefore = imported.rounds.slice(0, 3);

    useSessionStore.getState().addPlayer('Late Comer');
    expect(useSessionStore.getState().rounds.slice(0, 3)).toEqual(
      lockedRoundsBefore,
    );

    useSessionStore.getState().updateSetup({ courtCount: 1 });
    expect(useSessionStore.getState().rounds.slice(0, 3)).toEqual(
      lockedRoundsBefore,
    );
    expect(useSessionStore.getState().rounds[3]?.matches).toHaveLength(1);
    expect(useSessionStore.getState().rounds[3]?.matches[0]?.courtId).toBe(
      'C1',
    );
  });

  it('clears previousSessionBackup on clearSessionBackup and post-import mutations while preserving it on view actions', () => {
    const sharedEncoded = encodeSessionShare({
      config: {
        mode: 'doubles',
        courtIds: ['C1'],
        targetRounds: 4,
        timerSeconds: 300,
        balanceTiers: false,
        seed: 7,
      },
      players: [
        { id: 'p1', number: 1, name: 'Shared 1', tier: 'A', active: true },
        { id: 'p2', number: 2, name: 'Shared 2', tier: 'B', active: true },
        { id: 'p3', number: 3, name: 'Shared 3', tier: 'C', active: true },
        { id: 'p4', number: 4, name: 'Shared 4', tier: 'B', active: true },
      ],
      currentRoundIndex: 0,
      scores: {
        'r0-C1': { a: 21, b: 19 },
      },
    });

    const seedImportedWithBackup = () => {
      useSessionStore.getState().resetSession();
      useSessionStore.getState().updatePlayer('p1', { name: 'Local Captain' });

      expect(
        useSessionStore.getState().importSharedSession(sharedEncoded),
      ).toBe(true);
      expect(useSessionStore.getState().previousSessionBackup).not.toBeNull();
    };

    seedImportedWithBackup();
    useSessionStore.getState().setRound(2);
    useSessionStore.getState().prevRound();
    useSessionStore.getState().setTimerEnabled(true);
    useSessionStore.getState().setTimerEnabled(false);
    useSessionStore.getState().setHighlightedPlayer('p1');
    useSessionStore.getState().resetTimer(120);

    expect(useSessionStore.getState().previousSessionBackup).not.toBeNull();

    useSessionStore.getState().clearSessionBackup();

    expect(useSessionStore.getState().previousSessionBackup).toBeNull();
    expect(useSessionStore.getState().restorePreviousSession()).toBe(false);

    const mutators: readonly (() => void)[] = [
      () => {
        const m0 = useSessionStore.getState().rounds[0]?.matches[0];

        if (m0) {
          useSessionStore.getState().recordMatchScore(0, m0.matchId, 21, 14);
        }
      },
      () => {
        useSessionStore.getState().updatePlayer('p1', { name: 'Edited' });
      },
      () => {
        useSessionStore.getState().addPlayer('Late Arrival');
      },
      () => {
        useSessionStore.getState().updateSetup({ targetRounds: 6 });
      },
      () => {
        useSessionStore.getState().nextRound();
      },
      () => {
        useSessionStore.getState().extendRounds(2);
      },
      () => {
        useSessionStore.getState().reshuffle();
      },
      () => {
        useSessionStore.getState().removePlayer('p4');
      },
      () => {
        useSessionStore.getState().togglePlayerActive('p2');
      },
      () => {
        useSessionStore.getState().resetPlayerNames();
      },
      () => {
        const m0 = useSessionStore.getState().rounds[0]?.matches[0];

        if (m0) {
          useSessionStore.getState().clearMatchScore(0, m0.matchId);
        }
      },
      () => {
        useSessionStore.getState().startTimer();
      },
    ];

    for (const mutate of mutators) {
      seedImportedWithBackup();
      mutate();

      expect(useSessionStore.getState().previousSessionBackup).toBeNull();
    }
  });

  it('preserves previousSessionBackup on no-op updatePlayer, clearMatchScore, and resetPlayerNames calls', () => {
    const sharedEncoded = encodeSessionShare({
      config: {
        mode: 'doubles',
        courtIds: ['C1'],
        targetRounds: 3,
        timerSeconds: 300,
        balanceTiers: false,
        seed: 5,
      },
      players: [
        { id: 'p1', number: 1, name: 'メンバー 1', tier: 'B', active: true },
        { id: 'p2', number: 2, name: 'メンバー 2', tier: 'B', active: true },
        { id: 'p3', number: 3, name: 'メンバー 3', tier: 'B', active: true },
        { id: 'p4', number: 4, name: 'メンバー 4', tier: 'B', active: true },
      ],
      currentRoundIndex: 0,
    });

    useSessionStore.getState().resetSession();
    useSessionStore.getState().updatePlayer('p1', { name: 'Local Captain' });

    expect(useSessionStore.getState().importSharedSession(sharedEncoded)).toBe(
      true,
    );
    expect(useSessionStore.getState().previousSessionBackup).not.toBeNull();

    useSessionStore.getState().updatePlayer('p1', { name: 'メンバー 1' });
    useSessionStore.getState().updatePlayer('p1', { tier: 'B' });
    useSessionStore.getState().updatePlayer('p1', { name: '   ' });
    useSessionStore.getState().resetPlayerNames();

    const unscoredMatch = useSessionStore.getState().rounds[0]?.matches[0];

    expect(unscoredMatch).toBeDefined();

    if (unscoredMatch) {
      useSessionStore.getState().clearMatchScore(0, unscoredMatch.matchId);
    }

    expect(useSessionStore.getState().previousSessionBackup).not.toBeNull();
  });

  it('locks pre-join rounds on rewound unscored shares, handles localStorage getter SecurityError, caps gamesOffset, and wraps MAX_SEED', () => {
    // Rewound unscored share with late joiner at round 2
    useSessionStore.getState().nextRound();
    useSessionStore.getState().nextRound();
    useSessionStore.getState().addPlayer('遅刻メンバー', 'B');
    useSessionStore.getState().setRound(0);

    const rewoundSource = useSessionStore.getState();
    const preJoinRounds = rewoundSource.rounds.slice(0, 2);
    const encodedRewound = encodeSessionShare({
      config: rewoundSource.config,
      players: rewoundSource.players,
      currentRoundIndex: rewoundSource.currentRoundIndex,
      rounds: rewoundSource.rounds,
    });

    useSessionStore.getState().resetSession();
    expect(useSessionStore.getState().importSharedSession(encodedRewound)).toBe(
      true,
    );

    const importedRewound = useSessionStore.getState();

    expect(importedRewound.currentRoundIndex).toBe(0);
    expect(importedRewound.playedRoundIndices).toEqual([0, 1]);
    expect(
      getLockedRoundsCount(
        importedRewound.rounds,
        importedRewound.playedRoundIndices,
      ),
    ).toBe(2);

    useSessionStore.getState().reshuffle();
    expect(useSessionStore.getState().rounds.slice(0, 2)).toEqual(
      preJoinRounds,
    );

    // gamesOffset cap (MAX_GAMES_OFFSET) in addPlayer and updateSetup, and MAX_SEED wrap in reshuffle
    useSessionStore.setState((state) => ({
      config: {
        ...state.config,
        seed: MAX_SEED,
      },
      players: state.players.map((p) => ({
        ...p,
        gamesOffset: MAX_GAMES_OFFSET,
      })),
    }));

    const r0m0 = useSessionStore.getState().rounds[0]?.matches[0];

    if (r0m0) {
      useSessionStore.getState().recordMatchScore(0, r0m0.matchId, 21, 15);
    }

    useSessionStore.getState().addPlayer('Capped Add');
    expect(useSessionStore.getState().players.at(-1)?.gamesOffset).toBe(
      MAX_GAMES_OFFSET,
    );

    const countBeforeGrow = useSessionStore.getState().players.length;

    useSessionStore
      .getState()
      .updateSetup({ playerCount: countBeforeGrow + 1 });
    expect(useSessionStore.getState().players.at(-1)?.gamesOffset).toBe(
      MAX_GAMES_OFFSET,
    );

    useSessionStore.getState().reshuffle();
    expect(useSessionStore.getState().config.seed).toBe(1);

    // window.localStorage getter SecurityError falls back cleanly to memoryStorage
    const getterSpy = vi
      .spyOn(window, 'localStorage', 'get')
      .mockImplementation(() => {
        throw new DOMException('Blocked', 'SecurityError');
      });

    expect(() => {
      useSessionStore.getState().updateSetup({ timerSeconds: 300 });
    }).not.toThrow();
    expect(useSessionStore.getState().config.timerSeconds).toBe(300);

    getterSpy.mockRestore();
  });

  it('locks pre-return rounds on rewound unscored share round-trip for a paused player reactivated via togglePlayerActive', () => {
    useSessionStore.getState().updateSetup({ playerCount: 9 });
    useSessionStore.getState().togglePlayerActive('p1');
    useSessionStore.getState().nextRound();
    useSessionStore.getState().nextRound();
    useSessionStore.getState().togglePlayerActive('p1');

    const beforeShareP1 = useSessionStore
      .getState()
      .players.find((p) => p.id === 'p1');

    expect(beforeShareP1?.active).toBe(true);
    expect(beforeShareP1?.joinedAtRound).toBe(2);
    expect(beforeShareP1?.gamesOffset).toBe(2);

    useSessionStore.getState().setRound(0);

    const rewoundSource = useSessionStore.getState();
    const preReturnRounds = rewoundSource.rounds.slice(0, 2);
    const encoded = encodeSessionShare({
      config: rewoundSource.config,
      players: rewoundSource.players,
      currentRoundIndex: rewoundSource.currentRoundIndex,
      rounds: rewoundSource.rounds,
    });

    useSessionStore.getState().resetSession();
    expect(useSessionStore.getState().importSharedSession(encoded)).toBe(true);

    const imported = useSessionStore.getState();
    const importedP1 = imported.players.find((p) => p.id === 'p1');

    expect(imported.currentRoundIndex).toBe(0);
    expect(imported.playedRoundIndices).toEqual([0, 1]);
    expect(
      getLockedRoundsCount(imported.rounds, imported.playedRoundIndices),
    ).toBe(2);
    expect(importedP1?.active).toBe(true);
    expect(importedP1?.joinedAtRound).toBe(2);
    expect(importedP1?.gamesOffset).toBe(2);
    expect(imported.rounds.slice(0, 2)).toEqual(preReturnRounds);

    useSessionStore.getState().reshuffle();
    const postReshuffle = useSessionStore.getState();
    const fairness = evaluateFairness(
      postReshuffle.players,
      postReshuffle.rounds,
      postReshuffle.config.mode,
    );
    const p1Stats = calculatePlayerStats(
      postReshuffle.players,
      postReshuffle.rounds,
    ).find((s) => s.playerId === 'p1');

    expect(postReshuffle.config.seed).toBe(imported.config.seed + 1);
    expect(postReshuffle.rounds.slice(0, 2)).toEqual(preReturnRounds);
    expect(postReshuffle.rounds.slice(2)).not.toEqual(
      rewoundSource.rounds.slice(2),
    );
    expect(fairness.gamesSpread).toBeLessThanOrEqual(1);
    expect(p1Stats?.gamesScheduled).toBeGreaterThanOrEqual(7);
  });

  it('strips stale joinedAtRound and gamesOffset on generateSchedule fallback in sanitizePersistedState and importSharedSession while keeping seed-only score overlays', async () => {
    const playersWithStaleJoin = [
      ...createDefaultPlayers(4),
      {
        id: 'p5',
        number: 5,
        name: 'Stale Late',
        tier: 'B' as const,
        active: true,
        joinedAtRound: 15,
        gamesOffset: 8,
      },
    ];

    // 1. Persisted rounds mismatch (1 round vs targetRounds 5) triggers generateSchedule fallback and strips join metadata
    localStorage.setItem(
      SESSION_STORAGE_KEY,
      JSON.stringify({
        version: 0,
        state: {
          players: playersWithStaleJoin,
          config: {
            mode: 'doubles',
            courtIds: ['C1'],
            targetRounds: 5,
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
              restingPlayerIds: ['p5'],
            },
          ],
          currentRoundIndex: 0,
          highlightedPlayerId: null,
          timerRemainingSeconds: 600,
          nextPlayerSeq: 6,
          playedRoundIndices: [0],
        },
      }),
    );
    await useSessionStore.persist.rehydrate();

    const rehydratedFallback = useSessionStore.getState();
    const rehydratedP5 = rehydratedFallback.players.find((p) => p.id === 'p5');

    expect(rehydratedFallback.rounds).toHaveLength(5);
    expect(rehydratedFallback.playedRoundIndices).toEqual([]);
    expect(rehydratedP5?.joinedAtRound).toBeUndefined();
    expect(rehydratedP5?.gamesOffset).toBeUndefined();
    expect(
      evaluateFairness(
        rehydratedFallback.players,
        rehydratedFallback.rounds,
        'doubles',
      ).minGames,
    ).toBe(4);

    // Valid persisted rounds clamp out-of-range joinedAtRound to config.targetRounds
    localStorage.setItem(
      SESSION_STORAGE_KEY,
      JSON.stringify({
        version: 0,
        state: {
          players: playersWithStaleJoin,
          config: {
            mode: 'doubles',
            courtIds: ['C1'],
            targetRounds: 5,
            timerSeconds: 600,
            balanceTiers: false,
            seed: 1,
          },
          rounds: rehydratedFallback.rounds,
          currentRoundIndex: 0,
          highlightedPlayerId: null,
          timerRemainingSeconds: 600,
          nextPlayerSeq: 6,
          playedRoundIndices: [0, 1],
        },
      }),
    );
    await useSessionStore.persist.rehydrate();
    expect(
      useSessionStore.getState().players.find((p) => p.id === 'p5')
        ?.joinedAtRound,
    ).toBe(5);

    // 2. importSharedSession with rejected provided rounds strips join metadata and ignores rejected scores
    const rejectedRoundsImported = useSessionStore
      .getState()
      .importSharedSession({
        config: {
          mode: 'doubles',
          courtIds: ['C1'],
          targetRounds: 5,
          timerSeconds: 600,
          balanceTiers: false,
          seed: 1,
        },
        players: playersWithStaleJoin,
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
        scores: { 'r0-C1': { a: 21, b: 9 } },
      });

    expect(rejectedRoundsImported).toBe(true);
    const afterRejectedImport = useSessionStore.getState();
    const importedP5 = afterRejectedImport.players.find((p) => p.id === 'p5');

    expect(afterRejectedImport.rounds).toHaveLength(5);
    expect(afterRejectedImport.rounds[0]?.matches[0]?.score).toBeUndefined();
    expect(afterRejectedImport.playedRoundIndices).toEqual([]);
    expect(importedP5?.joinedAtRound).toBeUndefined();
    expect(importedP5?.gamesOffset).toBeUndefined();
    expect(
      evaluateFairness(
        afterRejectedImport.players,
        afterRejectedImport.rounds,
        'doubles',
      ).minGames,
    ).toBe(4);

    // 3. Seed-only share (rounds: undefined) preserves score overlay without falsely locking pre-join rounds
    const seedOnlyImported = useSessionStore.getState().importSharedSession({
      config: {
        mode: 'doubles',
        courtIds: ['C1'],
        targetRounds: 5,
        timerSeconds: 600,
        balanceTiers: false,
        seed: 1,
      },
      players: createDefaultPlayers(4),
      currentRoundIndex: 0,
      scores: { 'r0-C1': { a: 21, b: 17 } },
    });

    expect(seedOnlyImported).toBe(true);
    expect(
      useSessionStore.getState().rounds[0]?.matches[0]?.score?.teamAScore,
    ).toBe(21);
  });

  it('strips stale join offsets and dropped-round scores across encoded strings, raw wire tokens, seed-only, and empty-schedule imports', () => {
    const playersWithStaleJoin = [
      ...createDefaultPlayers(4),
      {
        id: 'p5',
        number: 5,
        name: 'Stale Late',
        tier: 'B' as const,
        active: true,
        joinedAtRound: 5,
        gamesOffset: 8,
      },
    ];

    // 1. Encoded string from snapshot with invalid rounds (matches: [] + wrong team size) + stale offsets + scores + currentRoundIndex > 0
    const invalidEncodedCases = [
      encodeSessionShare({
        config: {
          mode: 'doubles',
          courtIds: ['C1'],
          targetRounds: 5,
          timerSeconds: 600,
          balanceTiers: false,
          seed: 1,
        },
        players: playersWithStaleJoin,
        currentRoundIndex: 3,
        rounds: [{ roundIndex: 0, matches: [], restingPlayerIds: ['p5'] }],
        scores: { 'r0-C1': { a: 21, b: 10 } },
      }),
      encodeSessionShare({
        config: {
          mode: 'doubles',
          courtIds: ['C1'],
          targetRounds: 5,
          timerSeconds: 600,
          balanceTiers: false,
          seed: 1,
        },
        players: playersWithStaleJoin,
        currentRoundIndex: 3,
        rounds: [
          {
            roundIndex: 0,
            matches: [
              {
                matchId: 'r0-C1',
                courtId: 'C1',
                teamA: { playerIds: ['p1'] },
                teamB: { playerIds: ['p2'] },
                score: { teamAScore: 21, teamBScore: 7, updatedAt: 10 },
              },
            ],
            restingPlayerIds: ['p3', 'p4', 'p5'],
          },
        ],
        scores: { 'r0-C1': { a: 21, b: 7 } },
      }),
    ];

    for (const encodedInvalid of invalidEncodedCases) {
      useSessionStore.getState().resetSession();
      expect(
        useSessionStore.getState().importSharedSession(encodedInvalid),
      ).toBe(true);

      const imported = useSessionStore.getState();
      const importedP5 = imported.players.find((p) => p.id === 'p5');

      expect(imported.currentRoundIndex).toBe(0);
      expect(imported.rounds).toHaveLength(5);
      expect(imported.playedRoundIndices).toEqual([]);
      expect(imported.rounds[0]?.matches[0]?.score).toBeUndefined();
      expect(importedP5?.joinedAtRound).toBeUndefined();
      expect(importedP5?.gamesOffset).toBeUndefined();
      expect(
        evaluateFairness(imported.players, imported.rounds, 'doubles').minGames,
      ).toBe(4);
    }

    // 2. Crafted raw wire token with incomplete rounds (1 round for targetRounds: 5, i: 3) + offsets + scores
    const rawShortRoundsToken = encodeRawWire({
      w: SHARE_WIRE_VERSION,
      c: [0, [1], 5, 600, 0, 1],
      p: [1, 2, 3, 4, ['p5', 5, 'Stale Late', 'B', 1, 5, 8]],
      i: 3,
      r: ['10123'],
      s: { 'r0-C1': [21, 8] },
    });
    const decodedShortRounds = decodeSessionShare(rawShortRoundsToken);

    expect(decodedShortRounds).not.toBeNull();

    if (!decodedShortRounds) {
      throw new Error('Expected decodedShortRounds to be non-null');
    }

    for (const shortSource of [rawShortRoundsToken, decodedShortRounds]) {
      useSessionStore.getState().resetSession();
      expect(useSessionStore.getState().importSharedSession(shortSource)).toBe(
        true,
      );

      const afterRawShort = useSessionStore.getState();
      const rawShortP5 = afterRawShort.players.find((p) => p.id === 'p5');

      expect(afterRawShort.currentRoundIndex).toBe(0);
      expect(afterRawShort.rounds).toHaveLength(5);
      expect(afterRawShort.playedRoundIndices).toEqual([]);
      expect(afterRawShort.rounds[0]?.matches[0]?.score).toBeUndefined();
      expect(rawShortP5?.joinedAtRound).toBeUndefined();
      expect(rawShortP5?.gamesOffset).toBeUndefined();
      expect(
        evaluateFairness(afterRawShort.players, afterRawShort.rounds, 'doubles')
          .minGames,
      ).toBe(4);
    }

    // 3. Seed-only (rounds: undefined) with gamesOffset > 0 preserves currentRoundIndex & scores while stripping offsets
    const seedOnlySnapshot = {
      config: {
        mode: 'doubles' as const,
        courtIds: ['C1'] as const,
        targetRounds: 5,
        timerSeconds: 600,
        balanceTiers: false,
        seed: 1,
      },
      players: playersWithStaleJoin,
      currentRoundIndex: 2,
      scores: { 'r0-C1': { a: 21, b: 17 } },
    };
    const seedOnlyRawToken = encodeRawWire({
      w: SHARE_WIRE_VERSION,
      c: [0, [1], 5, 600, 0, 1],
      p: [1, 2, 3, 4, ['p5', 5, 'Stale Late', 'B', 1, 5, 8]],
      i: 2,
      s: { 'r0-C1': [21, 17] },
    });

    for (const seedSource of [
      seedOnlySnapshot,
      encodeSessionShare(seedOnlySnapshot),
      seedOnlyRawToken,
    ]) {
      useSessionStore.getState().resetSession();
      expect(useSessionStore.getState().importSharedSession(seedSource)).toBe(
        true,
      );

      const importedSeed = useSessionStore.getState();
      const seedP5 = importedSeed.players.find((p) => p.id === 'p5');

      expect(importedSeed.currentRoundIndex).toBe(2);
      expect(importedSeed.playedRoundIndices).toEqual([0, 1]);
      expect(importedSeed.rounds).toHaveLength(5);
      expect(importedSeed.rounds[0]?.matches[0]?.score?.teamAScore).toBe(21);
      expect(seedP5?.joinedAtRound).toBeUndefined();
      expect(seedP5?.gamesOffset).toBeUndefined();
      expect(
        evaluateFairness(importedSeed.players, importedSeed.rounds, 'doubles')
          .minGames,
      ).toBe(4);
    }

    // 4a. Empty-schedule (rounds: []) with playable courts > 0 resets currentRoundIndex to 0
    useSessionStore.getState().resetSession();
    expect(
      useSessionStore.getState().importSharedSession({
        ...seedOnlySnapshot,
        currentRoundIndex: 3,
        rounds: [],
      }),
    ).toBe(true);

    const afterEmptyPlayable = useSessionStore.getState();

    expect(afterEmptyPlayable.currentRoundIndex).toBe(0);
    expect(afterEmptyPlayable.playedRoundIndices).toEqual([]);
    expect(afterEmptyPlayable.rounds).toHaveLength(5);
    expect(afterEmptyPlayable.rounds[0]?.matches[0]?.score).toBeUndefined();
    expect(
      afterEmptyPlayable.players.find((p) => p.id === 'p5')?.gamesOffset,
    ).toBeUndefined();
    expect(
      evaluateFairness(
        afterEmptyPlayable.players,
        afterEmptyPlayable.rounds,
        'doubles',
      ).minGames,
    ).toBe(4);

    // 4b. Empty-schedule (rounds: []) with playable courts === 0 (3 active doubles players) strips stale offset before 4th player joins
    useSessionStore.getState().resetSession();
    expect(
      useSessionStore.getState().importSharedSession({
        config: {
          mode: 'doubles',
          courtIds: ['C1'],
          targetRounds: 5,
          timerSeconds: 600,
          balanceTiers: false,
          seed: 1,
        },
        players: [
          ...createDefaultPlayers(2),
          {
            id: 'p3',
            number: 3,
            name: 'Stale Three',
            tier: 'B',
            active: true,
            joinedAtRound: 4,
            gamesOffset: 8,
          },
        ],
        currentRoundIndex: 0,
        rounds: [],
        scores: { 'r0-C1': { a: 21, b: 14 } },
      }),
    ).toBe(true);

    const afterEmptyZeroCourts = useSessionStore.getState();
    const zeroCourtsP3 = afterEmptyZeroCourts.players.find(
      (p) => p.id === 'p3',
    );

    expect(afterEmptyZeroCourts.rounds).toEqual([]);
    expect(zeroCourtsP3?.joinedAtRound).toBeUndefined();
    expect(zeroCourtsP3?.gamesOffset).toBeUndefined();

    useSessionStore.getState().addPlayer('Four', 'B');
    const afterFourthJoined = useSessionStore.getState();

    expect(afterFourthJoined.rounds).toHaveLength(5);
    expect(
      evaluateFairness(
        afterFourthJoined.players,
        afterFourthJoined.rounds,
        'doubles',
      ).minGames,
    ).toBe(5);
  });

  it('handles non-array rounds (null) fallback and rejects raw wire r: [] with 0 playable courts in importSharedSession', () => {
    const nullRoundsSnapshot = {
      config: {
        mode: 'doubles' as const,
        courtIds: ['C1'] as const,
        targetRounds: 5,
        timerSeconds: 600,
        balanceTiers: false,
        seed: 1,
      },
      players: [
        ...createDefaultPlayers(4),
        {
          id: 'p5',
          number: 5,
          name: 'Null Rounds Late',
          tier: 'B' as const,
          active: true,
          joinedAtRound: 3,
          gamesOffset: 6,
        },
      ],
      currentRoundIndex: 3,
      rounds: null as unknown as Round[],
      scores: { 'r0-C1': { a: 21, b: 10 } },
    };

    for (const source of [
      nullRoundsSnapshot,
      encodeSessionShare(nullRoundsSnapshot),
    ]) {
      useSessionStore.getState().resetSession();
      expect(useSessionStore.getState().importSharedSession(source)).toBe(true);

      const imported = useSessionStore.getState();
      const importedP5 = imported.players.find((p) => p.id === 'p5');

      expect(imported.currentRoundIndex).toBe(0);
      expect(imported.playedRoundIndices).toEqual([]);
      expect(imported.rounds).toHaveLength(5);
      expect(imported.rounds[0]?.matches[0]?.score).toBeUndefined();
      expect(importedP5?.joinedAtRound).toBeUndefined();
      expect(importedP5?.gamesOffset).toBeUndefined();
    }

    // Raw wire r: [] with 0 playable courts (3 doubles players) must be rejected without mutating store
    useSessionStore.getState().resetSession();
    useSessionStore.getState().updateSetup({ mode: 'singles', playerCount: 4 });
    const prevMode = useSessionStore.getState().config.mode;
    const prevPlayers = useSessionStore.getState().players;
    const prevRounds = useSessionStore.getState().rounds;
    const rawEmptyZeroCourtToken = encodeRawWire({
      w: SHARE_WIRE_VERSION,
      c: [0, [1], 5, 600, 0, 1],
      p: [1, 2, 3],
      i: 0,
      r: [],
    });

    expect(
      useSessionStore.getState().importSharedSession(rawEmptyZeroCourtToken),
    ).toBe(false);
    expect(useSessionStore.getState().config.mode).toBe(prevMode);
    expect(useSessionStore.getState().players).toEqual(prevPlayers);
    expect(useSessionStore.getState().rounds).toEqual(prevRounds);
  });

  it('imports a valid 0-playable-court session with locked rounds and preserves fairness on subsequent addPlayer', () => {
    const zeroCourtLockedSnapshot = {
      config: {
        mode: 'doubles' as const,
        courtIds: ['C1'] as const,
        targetRounds: 5,
        timerSeconds: 600,
        balanceTiers: false,
        seed: 1,
      },
      players: [
        ...createDefaultPlayers(2),
        {
          id: 'p3',
          number: 3,
          name: 'メンバー 3',
          tier: 'B' as const,
          active: true,
          joinedAtRound: 1,
          gamesOffset: 1,
        },
      ],
      currentRoundIndex: 1,
      rounds: [
        {
          roundIndex: 0,
          matches: [
            {
              matchId: 'r0-C1',
              courtId: 'C1' as const,
              teamA: { playerIds: ['p1', 'p2'] as const },
              teamB: { playerIds: ['p3', 'p4'] as const },
              score: { teamAScore: 21, teamBScore: 16, updatedAt: 500 },
            },
          ],
          restingPlayerIds: [],
        },
      ],
      scores: { 'r0-C1': { a: 21, b: 16 } },
    };

    for (const source of [
      zeroCourtLockedSnapshot,
      encodeSessionShare(zeroCourtLockedSnapshot),
    ]) {
      useSessionStore.getState().resetSession();
      expect(useSessionStore.getState().importSharedSession(source)).toBe(true);

      const imported = useSessionStore.getState();
      const importedP3 = imported.players.find((p) => p.id === 'p3');

      expect(imported.rounds).toHaveLength(1);
      expect(imported.rounds[0]?.matches[0]?.teamB.playerIds).toEqual([
        'p3',
        'p4',
      ]);
      expect(imported.rounds[0]?.matches[0]?.score?.teamAScore).toBe(21);
      expect(imported.rounds[0]?.matches[0]?.score?.teamBScore).toBe(16);
      expect(imported.currentRoundIndex).toBe(0);
      expect(imported.playedRoundIndices).toEqual([0]);
      expect(imported.nextPlayerSeq).toBe(5);
      expect(importedP3?.joinedAtRound).toBe(1);
      expect(importedP3?.gamesOffset).toBe(1);

      useSessionStore.getState().addPlayer('Five', 'B');
      const afterAdd = useSessionStore.getState();
      const addedPlayer = afterAdd.players.find((p) => p.name === 'Five');
      const fairness = evaluateFairness(
        afterAdd.players,
        afterAdd.rounds,
        'doubles',
      );

      expect(addedPlayer?.id).toBe('p5');
      expect(addedPlayer?.number).toBe(5);
      expect(addedPlayer?.joinedAtRound).toBe(1);
      expect(addedPlayer?.gamesOffset).toBe(1);
      expect(afterAdd.rounds).toHaveLength(5);
      expect(afterAdd.rounds[0]?.matches[0]?.teamB.playerIds).toEqual([
        'p3',
        'p4',
      ]);
      expect(afterAdd.rounds[0]?.matches[0]?.score?.teamAScore).toBe(21);
      expect(afterAdd.playedRoundIndices).toEqual([0]);
      expect(fairness.hasIntraRoundDuplicate).toBe(false);
      expect(fairness.gamesSpread).toBeLessThanOrEqual(1);
    }
  });

  it('imports > MAX_PLAYERS truncated references safely and preserves non-canonical vs historical pN IDs without collision', () => {
    // 1. > MAX_PLAYERS (25 players) with rounds referencing the 25th player
    const players25 = Array.from({ length: MAX_PLAYERS + 1 }, (_, idx) => ({
      id: `p${idx + 1}`,
      number: idx + 1,
      name: `メンバー ${idx + 1}`,
      tier: 'B' as const,
      active: true,
      ...(idx === 0 ? { joinedAtRound: 1, gamesOffset: 3 } : {}),
    }));
    const oversizedSnapshot = {
      config: {
        mode: 'doubles' as const,
        courtIds: ['C1'] as const,
        targetRounds: 1,
        timerSeconds: 600,
        balanceTiers: false,
        seed: 1,
      },
      players: players25,
      currentRoundIndex: 0,
      rounds: [
        {
          roundIndex: 0,
          matches: [
            {
              matchId: 'r0-C1',
              courtId: 'C1' as const,
              teamA: { playerIds: ['p25', 'p1'] as const },
              teamB: { playerIds: ['p2', 'p3'] as const },
              score: { teamAScore: 21, teamBScore: 11, updatedAt: 10 },
            },
          ],
          restingPlayerIds: ['p4'],
        },
      ],
      scores: { 'r0-C1': { a: 21, b: 11 } },
    };

    for (const source of [
      oversizedSnapshot,
      encodeSessionShare(oversizedSnapshot),
    ]) {
      useSessionStore.getState().resetSession();
      expect(useSessionStore.getState().importSharedSession(source)).toBe(true);

      const imported = useSessionStore.getState();
      const referencedIds = imported.rounds.flatMap((round) => [
        ...round.matches.flatMap((match) => [
          ...match.teamA.playerIds,
          ...match.teamB.playerIds,
        ]),
        ...round.restingPlayerIds,
      ]);

      expect(imported.players).toHaveLength(MAX_PLAYERS);
      expect(imported.rounds).toHaveLength(1);
      expect(referencedIds).not.toContain('p25');
      expect(imported.rounds[0]?.matches[0]?.score).toBeUndefined();
      expect(imported.players[0]?.joinedAtRound).toBeUndefined();
      expect(imported.players[0]?.gamesOffset).toBeUndefined();
    }

    // 1b. Truncation-triggered drop with targetRounds: 2, currentRoundIndex: 1 resets currentRoundIndex and playedRoundIndices
    const oversizedResetSnapshot = {
      config: {
        mode: 'doubles' as const,
        courtIds: ['C1'] as const,
        targetRounds: 2,
        timerSeconds: 600,
        balanceTiers: false,
        seed: 1,
      },
      players: players25,
      currentRoundIndex: 1,
      rounds: [
        {
          roundIndex: 0,
          matches: [
            {
              matchId: 'r0-C1',
              courtId: 'C1' as const,
              teamA: { playerIds: ['p1', 'p2'] as const },
              teamB: { playerIds: ['p3', 'p4'] as const },
              score: { teamAScore: 21, teamBScore: 11, updatedAt: 10 },
            },
          ],
          restingPlayerIds: ['p5'],
        },
        {
          roundIndex: 1,
          matches: [
            {
              matchId: 'r1-C1',
              courtId: 'C1' as const,
              teamA: { playerIds: ['p25', 'p1'] as const },
              teamB: { playerIds: ['p2', 'p3'] as const },
            },
          ],
          restingPlayerIds: ['p4'],
        },
      ],
      scores: { 'r0-C1': { a: 21, b: 11 } },
    };

    for (const source of [
      oversizedResetSnapshot,
      encodeSessionShare(oversizedResetSnapshot),
    ]) {
      useSessionStore.getState().resetSession();
      expect(useSessionStore.getState().importSharedSession(source)).toBe(true);

      const imported = useSessionStore.getState();
      const referencedIds = imported.rounds.flatMap((round) => [
        ...round.matches.flatMap((match) => [
          ...match.teamA.playerIds,
          ...match.teamB.playerIds,
        ]),
        ...round.restingPlayerIds,
      ]);

      expect(imported.players).toHaveLength(MAX_PLAYERS);
      expect(imported.rounds).toHaveLength(2);
      expect(imported.currentRoundIndex).toBe(0);
      expect(imported.playedRoundIndices).toEqual([]);
      expect(referencedIds).not.toContain('p25');
      expect(imported.rounds[0]?.matches[0]?.score).toBeUndefined();
      expect(imported.players[0]?.joinedAtRound).toBeUndefined();
      expect(imported.players[0]?.gamesOffset).toBeUndefined();
    }

    // 1c. Truncated 25th player sharing id 'p1' with kept player conservatively drops rounds
    const players25DuplicateId = [
      ...players25.slice(0, MAX_PLAYERS),
      {
        id: 'p1',
        number: 25,
        name: 'Duplicate 25',
        tier: 'B' as const,
        active: true,
      },
    ];
    const duplicateIdOversizedSnapshot = {
      config: {
        mode: 'doubles' as const,
        courtIds: ['C1'] as const,
        targetRounds: 2,
        timerSeconds: 600,
        balanceTiers: false,
        seed: 1,
      },
      players: players25DuplicateId,
      currentRoundIndex: 1,
      rounds: [
        {
          roundIndex: 0,
          matches: [
            {
              matchId: 'r0-C1',
              courtId: 'C1' as const,
              teamA: { playerIds: ['p1', 'p2'] as const },
              teamB: { playerIds: ['p3', 'p4'] as const },
              score: { teamAScore: 21, teamBScore: 12, updatedAt: 10 },
            },
          ],
          restingPlayerIds: ['p5'],
        },
        {
          roundIndex: 1,
          matches: [
            {
              matchId: 'r1-C1',
              courtId: 'C1' as const,
              teamA: { playerIds: ['p1', 'p3'] as const },
              teamB: { playerIds: ['p2', 'p4'] as const },
            },
          ],
          restingPlayerIds: ['p5'],
        },
      ],
      scores: { 'r0-C1': { a: 21, b: 12 } },
    };

    for (const source of [
      duplicateIdOversizedSnapshot,
      encodeSessionShare(duplicateIdOversizedSnapshot),
    ]) {
      useSessionStore.getState().resetSession();
      expect(useSessionStore.getState().importSharedSession(source)).toBe(true);

      const imported = useSessionStore.getState();

      expect(imported.players).toHaveLength(MAX_PLAYERS);
      expect(imported.rounds).toHaveLength(2);
      expect(imported.currentRoundIndex).toBe(0);
      expect(imported.playedRoundIndices).toEqual([]);
      expect(imported.rounds[0]?.matches[0]?.score).toBeUndefined();
      expect(imported.players[0]?.joinedAtRound).toBeUndefined();
      expect(imported.players[0]?.gamesOffset).toBeUndefined();
    }

    // 1d. Legitimately deleted historical p99 survives > MAX_PLAYERS truncation and sets nextPlayerSeq
    const historicalSurvivalSnapshot = {
      config: {
        mode: 'doubles' as const,
        courtIds: ['C1'] as const,
        targetRounds: 1,
        timerSeconds: 600,
        balanceTiers: false,
        seed: 1,
      },
      players: players25,
      currentRoundIndex: 0,
      rounds: [
        {
          roundIndex: 0,
          matches: [
            {
              matchId: 'r0-C1',
              courtId: 'C1' as const,
              teamA: { playerIds: ['p1', 'p2'] as const },
              teamB: { playerIds: ['p3', 'p99'] as const },
              score: { teamAScore: 21, teamBScore: 14, updatedAt: 10 },
            },
          ],
          restingPlayerIds: ['p5'],
        },
      ],
      scores: { 'r0-C1': { a: 21, b: 14 } },
    };

    for (const source of [
      historicalSurvivalSnapshot,
      encodeSessionShare(historicalSurvivalSnapshot),
    ]) {
      useSessionStore.getState().resetSession();
      expect(useSessionStore.getState().importSharedSession(source)).toBe(true);

      const imported = useSessionStore.getState();

      expect(imported.players).toHaveLength(MAX_PLAYERS);
      expect(imported.rounds).toHaveLength(1);
      expect(imported.rounds[0]?.matches[0]?.teamB.playerIds).toEqual([
        'p3',
        'p99',
      ]);
      expect(imported.rounds[0]?.matches[0]?.score?.teamAScore).toBe(21);
      expect(imported.rounds[0]?.matches[0]?.score?.teamBScore).toBe(14);
      expect(imported.players[0]?.joinedAtRound).toBe(1);
      expect(imported.players[0]?.gamesOffset).toBe(3);
      expect(imported.nextPlayerSeq).toBe(100);
    }

    // 2. Non-canonical player IDs + historical pN IDs in rounds keep separation and compute nextPlayerSeq above all IDs
    const nonCanonicalSnapshot = {
      config: {
        mode: 'doubles' as const,
        courtIds: ['C1'] as const,
        targetRounds: 1,
        timerSeconds: 600,
        balanceTiers: false,
        seed: 1,
      },
      players: [
        {
          id: 'non-canon-first',
          number: 2,
          name: 'First',
          tier: 'B' as const,
          active: true,
        },
        {
          id: 'p2',
          number: 1,
          name: 'Kept P2',
          tier: 'B' as const,
          active: true,
        },
        {
          id: 'non-canon-rest',
          number: 5,
          name: 'Rest Fallback',
          tier: 'B' as const,
          active: true,
        },
        {
          id: 'non-canon-match',
          number: 6,
          name: 'Match Fallback',
          tier: 'B' as const,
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
              courtId: 'C1' as const,
              teamA: { playerIds: ['non-canon-first', 'p2'] as const },
              teamB: { playerIds: ['non-canon-match', 'p6'] as const },
              score: { teamAScore: 21, teamBScore: 15, updatedAt: 100 },
            },
          ],
          restingPlayerIds: ['p5', 'non-canon-rest'],
        },
      ],
      scores: { 'r0-C1': { a: 21, b: 15 } },
    };

    for (const source of [
      nonCanonicalSnapshot,
      encodeSessionShare(nonCanonicalSnapshot),
    ]) {
      useSessionStore.getState().resetSession();
      expect(useSessionStore.getState().importSharedSession(source)).toBe(true);

      const imported = useSessionStore.getState();

      expect(imported.players.map((p) => p.id)).toEqual([
        'p3',
        'p2',
        'p7',
        'p8',
      ]);
      expect(imported.rounds[0]?.matches[0]?.teamA.playerIds).toEqual([
        'p3',
        'p2',
      ]);
      expect(imported.rounds[0]?.matches[0]?.teamB.playerIds).toEqual([
        'p8',
        'p6',
      ]);
      expect(imported.rounds[0]?.restingPlayerIds).toEqual(['p5', 'p7']);
      expect(imported.rounds[0]?.matches[0]?.score?.teamAScore).toBe(21);
      expect(imported.nextPlayerSeq).toBe(9);
    }
  });
});
