import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  calculatePlayerStats,
  evaluateFairness,
  MAX_PLAYERS,
  type Round,
} from '@/domain';
import {
  COPY,
  formatCourtName,
  formatDefaultPlayerName,
  formatPlayerAccessibleLabel,
  formatPlayerLabel,
  isDefaultPlayerLabel,
  isDefaultPlayerName,
  resolvePlayerById,
} from '../labels';
import {
  MAX_GAMES_OFFSET,
  MAX_PLAYER_NAME_LENGTH,
  MAX_SEED,
  MIN_TARGET_ROUNDS,
  truncatePlayerName,
} from '../playerValidation';
import {
  createDefaultPlayers,
  createInitialSessionState,
  getLockedRoundsCount,
  hasActiveSessionData,
  MAX_TARGET_ROUNDS,
  SESSION_STORAGE_KEY,
  useSessionStore,
} from '../sessionStore';
import {
  decodeSessionShare,
  encodeSessionShare,
  extractScoresFromRounds,
  SHARE_WIRE_VERSION,
} from '../urlCodec';

function encodeRawWire(payload: unknown): string {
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

describe('sessionStore', () => {
  beforeEach(() => {
    localStorage.clear();
    useSessionStore.setState({
      ...createInitialSessionState(),
    });
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('initializes with default 8 players (メンバー 1..8), C1+C2 doubles, 10 rounds, and timerEnabled=false', () => {
    const state = useSessionStore.getState();

    expect(state.players).toHaveLength(8);
    expect(state.players.map((p) => p.name)).toEqual([
      'メンバー 1',
      'メンバー 2',
      'メンバー 3',
      'メンバー 4',
      'メンバー 5',
      'メンバー 6',
      'メンバー 7',
      'メンバー 8',
    ]);
    expect(state.players.every((p) => p.tier === 'B' && p.active)).toBe(true);
    expect(state.config).toEqual({
      mode: 'doubles',
      courtIds: ['C1', 'C2'],
      targetRounds: 10,
      timerSeconds: 600,
      balanceTiers: false,
      seed: 1,
    });
    expect(state.rounds).toHaveLength(10);
    expect(state.rounds[0]?.matches.map((m) => m.courtId)).toEqual([
      'C1',
      'C2',
    ]);
    expect(state.currentRoundIndex).toBe(0);
    expect(state.highlightedPlayerId).toBeNull();
    expect(state.timerEnabled).toBe(false);
    expect(state.timerRemainingSeconds).toBe(600);
    expect(state.timerRunning).toBe(false);
  });

  it('clamps currentRoundIndex when dropping from 8 to 4 players or below min players', () => {
    useSessionStore.getState().setRound(8);

    expect(useSessionStore.getState().currentRoundIndex).toBe(8);

    useSessionStore.getState().updateSetup({
      playerCount: 4,
      targetRounds: 3,
    });

    let state = useSessionStore.getState();

    expect(state.players).toHaveLength(4);
    expect(state.rounds).toHaveLength(3);
    expect(state.currentRoundIndex).toBe(2);

    useSessionStore.getState().updateSetup({ playerCount: 3 });
    state = useSessionStore.getState();

    expect(state.players).toHaveLength(3);
    expect(state.rounds).toHaveLength(0);
    expect(state.currentRoundIndex).toBe(0);
  });

  it('maps courtCount (1..6) to canonical C1..Ck courtIds across setup and schedule', () => {
    useSessionStore.getState().updateSetup({
      playerCount: 16,
      courtCount: 4,
    });

    expect(useSessionStore.getState().config.courtIds).toEqual([
      'C1',
      'C2',
      'C3',
      'C4',
    ]);

    useSessionStore.getState().updateSetup({ courtCount: 0 });
    expect(useSessionStore.getState().config.courtIds).toEqual(['C1']);

    useSessionStore.getState().updateSetup({ courtCount: 99 });
    expect(useSessionStore.getState().config.courtIds).toEqual([
      'C1',
      'C2',
      'C3',
      'C4',
      'C5',
      'C6',
    ]);

    useSessionStore.getState().updateSetup({
      playerCount: 8,
      courtCount: 2,
      targetRounds: 6,
    });

    const state = useSessionStore.getState();

    expect(state.config.courtIds).toEqual(['C1', 'C2']);
    expect(state.rounds).toHaveLength(6);

    for (const round of state.rounds) {
      expect(round.matches.map((m) => m.courtId)).toEqual(['C1', 'C2']);
    }
  });

  it('clears incompatible scores on mode change and syncs paused timer on timerSeconds change', () => {
    const firstMatch = useSessionStore.getState().rounds[0]?.matches[0];

    expect(firstMatch).toBeDefined();

    if (firstMatch) {
      useSessionStore
        .getState()
        .recordMatchScore(0, firstMatch.matchId, 21, 15);
    }

    expect(
      useSessionStore.getState().rounds[0]?.matches[0]?.score,
    ).toBeDefined();

    useSessionStore.getState().updateSetup({
      mode: 'singles',
      timerSeconds: 420,
    });

    const state = useSessionStore.getState();

    expect(state.config.mode).toBe('singles');
    expect(state.rounds[0]?.matches[0]?.teamA.playerIds).toHaveLength(1);
    expect(state.rounds[0]?.matches[0]?.score).toBeUndefined();
    expect(state.timerRemainingSeconds).toBe(420);
  });

  it('keeps nextRound and prevRound safe on 1-round and 0-round schedules without NaN', () => {
    useSessionStore.getState().updateSetup({ targetRounds: 1 });

    expect(useSessionStore.getState().rounds).toHaveLength(1);

    useSessionStore.getState().nextRound();

    expect(useSessionStore.getState().currentRoundIndex).toBe(0);
    expect(Number.isNaN(useSessionStore.getState().currentRoundIndex)).toBe(
      false,
    );

    useSessionStore.getState().prevRound();

    expect(useSessionStore.getState().currentRoundIndex).toBe(0);

    useSessionStore.getState().updateSetup({ playerCount: 3 });

    expect(useSessionStore.getState().rounds).toHaveLength(0);

    useSessionStore.getState().nextRound();

    expect(useSessionStore.getState().currentRoundIndex).toBe(0);
    expect(Number.isNaN(useSessionStore.getState().currentRoundIndex)).toBe(
      false,
    );

    useSessionStore.getState().prevRound();

    expect(useSessionStore.getState().currentRoundIndex).toBe(0);
  });

  it('extends rounds cleanly and preserves existing rounds, and reshuffles only unscored rounds', () => {
    const r0m0 = useSessionStore.getState().rounds[0]?.matches[0];

    expect(r0m0).toBeDefined();

    if (r0m0) {
      useSessionStore.getState().recordMatchScore(0, r0m0.matchId, 21, 18);
    }

    const lockedRound0Before = useSessionStore.getState().rounds[0];

    useSessionStore.getState().reshuffle();

    const afterReshuffle = useSessionStore.getState();

    expect(afterReshuffle.config.seed).toBe(2);
    expect(afterReshuffle.rounds[0]).toEqual(lockedRound0Before);

    useSessionStore.getState().extendRounds();

    const afterExtend = useSessionStore.getState();

    expect(afterExtend.rounds).toHaveLength(15);
    expect(afterExtend.config.targetRounds).toBe(15);
    expect(afterExtend.rounds[0]).toEqual(lockedRound0Before);

    for (let i = 0; i < 10; i += 1) {
      useSessionStore.getState().extendRounds(10);
    }

    expect(useSessionStore.getState().rounds.length).toBeLessThanOrEqual(
      MAX_TARGET_ROUNDS,
    );
  });

  it('sets fair gamesOffset and joinedAtRound for late-joining players', () => {
    const stateBefore = useSessionStore.getState();

    for (let r = 0; r < 2; r += 1) {
      for (const match of stateBefore.rounds[r]?.matches ?? []) {
        useSessionStore.getState().recordMatchScore(r, match.matchId, 21, 16);
      }
    }

    useSessionStore.getState().setRound(2);
    useSessionStore.getState().addPlayer('途中 太郎', 'A');

    const after = useSessionStore.getState();
    const latePlayer = after.players.find((p) => p.name === '途中 太郎');

    expect(after.players).toHaveLength(9);
    expect(latePlayer).toBeDefined();
    expect(latePlayer?.tier).toBe('A');
    expect(latePlayer?.joinedAtRound).toBe(2);
    expect(latePlayer?.gamesOffset).toBe(2);

    const futureRounds = after.rounds.slice(2);
    const futureCounts = new Map<string, number>();

    for (const round of futureRounds) {
      for (const match of round.matches) {
        for (const id of [...match.teamA.playerIds, ...match.teamB.playerIds]) {
          futureCounts.set(id, (futureCounts.get(id) ?? 0) + 1);
        }
      }
    }

    const values = Array.from(futureCounts.values());

    expect(Math.max(...values) - Math.min(...values)).toBeLessThanOrEqual(1);

    const fairness = evaluateFairness(
      after.players,
      after.rounds,
      after.config.mode,
    );

    expect(fairness.hasIntraRoundDuplicate).toBe(false);

    while (useSessionStore.getState().players.length < MAX_PLAYERS) {
      useSessionStore.getState().addPlayer('Extra');
    }

    expect(useSessionStore.getState().players).toHaveLength(MAX_PLAYERS);
    useSessionStore.getState().addPlayer('Overflow');
    expect(useSessionStore.getState().players).toHaveLength(MAX_PLAYERS);
  });

  it('preserves scored rounds while regenerating unscored rounds on togglePlayerActive and removePlayer', () => {
    const r0 = useSessionStore.getState().rounds[0];

    expect(r0).toBeDefined();

    for (const match of r0?.matches ?? []) {
      useSessionStore.getState().recordMatchScore(0, match.matchId, 21, 14);
    }

    const lockedRound0 = useSessionStore.getState().rounds[0];

    useSessionStore.getState().togglePlayerActive('p2');

    let state = useSessionStore.getState();

    expect(state.players.find((p) => p.id === 'p2')?.active).toBe(false);
    expect(state.rounds[0]).toEqual(lockedRound0);

    for (const round of state.rounds.slice(1)) {
      const playingIds = round.matches.flatMap((m) => [
        ...m.teamA.playerIds,
        ...m.teamB.playerIds,
      ]);

      expect(playingIds).not.toContain('p2');
    }

    useSessionStore.getState().setRound(9);
    useSessionStore.getState().removePlayer('p3');
    state = useSessionStore.getState();

    expect(state.players.some((p) => p.id === 'p3')).toBe(false);
    expect(state.rounds[0]).toEqual(lockedRound0);

    for (const round of state.rounds.slice(1)) {
      const playingIds = round.matches.flatMap((m) => [
        ...m.teamA.playerIds,
        ...m.teamB.playerIds,
      ]);

      expect(playingIds).not.toContain('p3');
    }
  });

  it('records and clears match scores while rejecting negative or non-integer values', () => {
    const r0m0 = useSessionStore.getState().rounds[0]?.matches[0];

    expect(r0m0).toBeDefined();

    if (!r0m0) {
      return;
    }

    useSessionStore.getState().recordMatchScore(0, r0m0.matchId, -1, 21);

    expect(
      useSessionStore.getState().rounds[0]?.matches[0]?.score,
    ).toBeUndefined();

    useSessionStore.getState().recordMatchScore(0, r0m0.matchId, 21.5, 19);

    expect(
      useSessionStore.getState().rounds[0]?.matches[0]?.score,
    ).toBeUndefined();

    useSessionStore.getState().recordMatchScore(0, r0m0.matchId, 21, 19);

    const saved = useSessionStore.getState().rounds[0]?.matches[0]?.score;

    expect(saved?.teamAScore).toBe(21);
    expect(saved?.teamBScore).toBe(19);

    useSessionStore.getState().clearMatchScore(0, r0m0.matchId);

    expect(
      useSessionStore.getState().rounds[0]?.matches[0]?.score,
    ).toBeUndefined();
  });

  it('handles countdown timer start, tick, zero-stop, pause, and reset cleanly', () => {
    useSessionStore.getState().resetTimer(2);

    expect(useSessionStore.getState().timerRemainingSeconds).toBe(2);
    expect(useSessionStore.getState().timerRunning).toBe(false);

    useSessionStore.getState().tickTimer();

    expect(useSessionStore.getState().timerRemainingSeconds).toBe(2);

    useSessionStore.getState().startTimer();

    expect(useSessionStore.getState().timerRunning).toBe(true);

    useSessionStore.getState().tickTimer();

    expect(useSessionStore.getState().timerRemainingSeconds).toBe(1);
    expect(useSessionStore.getState().timerRunning).toBe(true);

    useSessionStore.getState().tickTimer();

    expect(useSessionStore.getState().timerRemainingSeconds).toBe(0);
    expect(useSessionStore.getState().timerRunning).toBe(false);

    useSessionStore.getState().startTimer();

    expect(useSessionStore.getState().timerRunning).toBe(false);

    useSessionStore.getState().resetTimer();

    expect(useSessionStore.getState().timerRemainingSeconds).toBe(600);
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

  it('provides Japanese COPY, court name formatting, and player label helpers', () => {
    expect(formatCourtName('C1')).toBe('第1コート');
    expect(formatCourtName('C2')).toBe('第2コート');
    expect(formatCourtName('C3')).toBe('第3コート');
    expect(formatCourtName('C4')).toBe('第4コート');
    expect(formatCourtName('C5')).toBe('第5コート');
    expect(formatCourtName('C6')).toBe('第6コート');

    expect(formatDefaultPlayerName(1)).toBe('メンバー 1');
    expect(formatDefaultPlayerName(12)).toBe('メンバー 12');

    expect(isDefaultPlayerName('メンバー 3', 3)).toBe(true);
    expect(isDefaultPlayerName('Player 3', 3)).toBe(false);
    expect(isDefaultPlayerName('メンバー 4', 3)).toBe(false);
    expect(isDefaultPlayerName('佐藤', 3)).toBe(false);

    expect(isDefaultPlayerLabel({ number: 3, name: 'メンバー 3' })).toBe(true);
    expect(isDefaultPlayerLabel({ number: 3, name: 'Player 3' })).toBe(false);
    expect(isDefaultPlayerLabel({ number: 3, name: '佐藤' })).toBe(false);
    expect(isDefaultPlayerLabel({ number: 0, name: 'メンバー 0' })).toBe(false);

    expect(formatPlayerLabel({ number: 4, name: 'メンバー 4' })).toBe('#4');
    expect(formatPlayerLabel({ number: 4, name: 'Player 4' })).toBe(
      '#4 Player 4',
    );
    expect(formatPlayerLabel({ number: 4, name: '高橋' })).toBe('#4 高橋');
    expect(formatPlayerLabel({ number: 0, name: 'p99' })).toBe('p99');

    expect(formatPlayerAccessibleLabel({ number: 2, name: 'メンバー 2' })).toBe(
      '#2 メンバー 2',
    );
    expect(formatPlayerAccessibleLabel({ number: 2, name: 'Player 2' })).toBe(
      '#2 Player 2',
    );
    expect(formatPlayerAccessibleLabel({ number: 1, name: '佐藤' })).toBe(
      '#1 佐藤',
    );
    expect(formatPlayerAccessibleLabel({ number: 0, name: 'p99' })).toBe('p99');

    expect(resolvePlayerById(new Map(), 'missing')).toEqual({
      id: 'missing',
      number: 0,
      name: 'missing',
      active: false,
    });

    expect(COPY.errorBoundary.resetCta).toBe('セッションをリセット');
    expect(COPY.share.copiedToast).toBe('URLをコピーしました');
    expect(COPY.share.confirmImportCta).toBe('読み込む');
    expect(COPY.share.undoImportCta).toBe('元に戻す');
    expect(COPY.share.restoredBanner).toBe('直前のセッションに戻しました');

    useSessionStore.getState().addPlayer('   ');
    expect(useSessionStore.getState().players.at(-1)?.name).toBe('メンバー 9');
  });

  it('detects active session data cleanly via hasActiveSessionData', () => {
    expect(hasActiveSessionData(useSessionStore.getState())).toBe(false);

    // Basic setup count/court tweaks without active play remain false
    useSessionStore.getState().updateSetup({
      playerCount: 10,
      courtCount: 3,
    });
    expect(hasActiveSessionData(useSessionStore.getState())).toBe(false);

    useSessionStore.getState().setRound(1);
    expect(hasActiveSessionData(useSessionStore.getState())).toBe(true);
    useSessionStore.getState().setRound(0);
    expect(hasActiveSessionData(useSessionStore.getState())).toBe(false);

    useSessionStore.getState().updatePlayer('p1', { name: '佐藤' });
    expect(hasActiveSessionData(useSessionStore.getState())).toBe(true);
    useSessionStore.getState().resetPlayerNames();
    expect(useSessionStore.getState().players[0]?.name).toBe('メンバー 1');
    expect(hasActiveSessionData(useSessionStore.getState())).toBe(false);

    useSessionStore.getState().updatePlayer('p2', { tier: 'A' });
    expect(hasActiveSessionData(useSessionStore.getState())).toBe(true);

    useSessionStore.getState().resetSession();
    expect(hasActiveSessionData(useSessionStore.getState())).toBe(false);

    useSessionStore.getState().togglePlayerActive('p3');
    expect(hasActiveSessionData(useSessionStore.getState())).toBe(true);

    useSessionStore.getState().resetSession();
    const m0 = useSessionStore.getState().rounds[0]?.matches[0];

    if (m0) {
      useSessionStore.getState().recordMatchScore(0, m0.matchId, 21, 12);
    }

    expect(hasActiveSessionData(useSessionStore.getState())).toBe(true);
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

  it('maintains monotonic player IDs, historical ID protection, and pre-lock slider stash', () => {
    // Pre-lock tail stash restores custom names and tiers when shrinking 8 -> 5 -> 8
    useSessionStore
      .getState()
      .updatePlayer('p6', { name: 'Six Custom', tier: 'A' });
    useSessionStore
      .getState()
      .updatePlayer('p8', { name: 'Eight Custom', tier: 'C' });

    useSessionStore.getState().updateSetup({ playerCount: 5 });
    expect(useSessionStore.getState().players).toHaveLength(5);

    useSessionStore.getState().updateSetup({ playerCount: 8 });
    const restoredPreLock = useSessionStore.getState().players;

    expect(restoredPreLock).toHaveLength(8);
    expect(restoredPreLock.find((p) => p.id === 'p6')?.name).toBe('Six Custom');
    expect(restoredPreLock.find((p) => p.id === 'p6')?.tier).toBe('A');
    expect(restoredPreLock.find((p) => p.id === 'p8')?.name).toBe(
      'Eight Custom',
    );
    expect(restoredPreLock.find((p) => p.id === 'p8')?.tier).toBe('C');

    // Inactive player is dropped first when shrinking pre-lock
    useSessionStore.getState().togglePlayerActive('p3');
    useSessionStore.getState().updateSetup({ playerCount: 7 });
    expect(useSessionStore.getState().players.some((p) => p.id === 'p3')).toBe(
      false,
    );
    expect(useSessionStore.getState().players.some((p) => p.id === 'p8')).toBe(
      true,
    );

    // Post-lock monotonic IDs never reuse deleted player IDs (p3, p9)
    useSessionStore.getState().resetSession();
    const r0 = useSessionStore.getState().rounds[0];

    for (const m of r0?.matches ?? []) {
      useSessionStore.getState().recordMatchScore(0, m.matchId, 21, 15);
    }

    useSessionStore.getState().addPlayer('Nine');
    expect(useSessionStore.getState().players.at(-1)?.id).toBe('p9');
    expect(useSessionStore.getState().nextPlayerSeq).toBe(10);

    // p3 is still referenced in locked Round 0
    useSessionStore.getState().removePlayer('p3');
    useSessionStore.getState().removePlayer('p9');

    useSessionStore.getState().addPlayer('Ten');
    const addedTen = useSessionStore
      .getState()
      .players.find((p) => p.name === 'Ten');

    expect(addedTen?.id).toBe('p10');
    expect(addedTen?.number).toBe(10);
    expect(useSessionStore.getState().nextPlayerSeq).toBe(11);

    // Post-lock slider shrink then grow allocates fresh p11/p12 rather than reusing p8
    useSessionStore.getState().updateSetup({ playerCount: 6 });
    useSessionStore.getState().updateSetup({ playerCount: 8 });
    const postGrowIds = useSessionStore.getState().players.map((p) => p.id);

    expect(postGrowIds).toContain('p11');
    expect(postGrowIds).toContain('p12');
    expect(postGrowIds).not.toContain('p3');
  });

  it('tracks playedRoundIndices and keeps updateSetup non-destructive for timer/rounds edits', () => {
    const initialRounds = useSessionStore.getState().rounds;
    const round0Before = initialRounds[0];
    const round5Before = initialRounds[5];

    // Changing only timerSeconds preserves exact rounds reference without reshuffling
    useSessionStore.getState().updateSetup({ timerSeconds: 420 });
    expect(useSessionStore.getState().rounds).toBe(initialRounds);
    expect(useSessionStore.getState().timerRemainingSeconds).toBe(420);

    useSessionStore.getState().updateSetup({ targetRounds: 14 });
    expect(useSessionStore.getState().rounds).toHaveLength(14);
    expect(useSessionStore.getState().rounds[0]).toEqual(round0Before);
    expect(useSessionStore.getState().rounds[5]).toEqual(round5Before);

    useSessionStore.getState().updateSetup({ targetRounds: 6 });
    expect(useSessionStore.getState().rounds).toHaveLength(6);
    expect(useSessionStore.getState().rounds[5]).toEqual(round5Before);

    // startTimer and nextRound record playedRoundIndices (while setRound does not)
    useSessionStore.getState().startTimer();
    expect(useSessionStore.getState().playedRoundIndices).toEqual([0]);
    useSessionStore.getState().pauseTimer();

    useSessionStore.getState().nextRound();
    expect(useSessionStore.getState().currentRoundIndex).toBe(1);
    useSessionStore.getState().nextRound();
    expect(useSessionStore.getState().playedRoundIndices).toEqual([0, 1]);

    // Reshuffle locks rounds 0..1 even with 0 recorded scores
    const lockedR0 = useSessionStore.getState().rounds[0];
    const lockedR1 = useSessionStore.getState().rounds[1];

    useSessionStore.getState().reshuffle();
    expect(useSessionStore.getState().rounds[0]).toEqual(lockedR0);
    expect(useSessionStore.getState().rounds[1]).toEqual(lockedR1);

    useSessionStore.getState().updateSetup({ mode: 'singles' });
    expect(useSessionStore.getState().playedRoundIndices).toEqual([]);
  });

  it('uses wall-clock timerEndsAt and suppresses intermediate localStorage writes during ticks', () => {
    const setItemSpy = vi.spyOn(Storage.prototype, 'setItem');
    let fakeNow = 100_000;
    vi.spyOn(Date, 'now').mockImplementation(() => fakeNow);

    useSessionStore.getState().resetTimer(10);
    setItemSpy.mockClear();

    useSessionStore.getState().startTimer();
    expect(setItemSpy).toHaveBeenCalledTimes(1);
    expect(useSessionStore.getState().timerEndsAt).toBe(110_000);
    expect(useSessionStore.getState().playedRoundIndices).toEqual([0]);

    // Intermediate ticks (including a 4s background jump) do NOT write localStorage
    fakeNow = 101_000;
    useSessionStore.getState().tickTimer(fakeNow);
    expect(useSessionStore.getState().timerRemainingSeconds).toBe(9);
    expect(useSessionStore.getState().timerRunning).toBe(true);
    expect(setItemSpy).toHaveBeenCalledTimes(1);

    fakeNow = 105_200;
    useSessionStore.getState().tickTimer(fakeNow);
    expect(useSessionStore.getState().timerRemainingSeconds).toBe(5);
    expect(setItemSpy).toHaveBeenCalledTimes(1);

    fakeNow = 106_500;
    useSessionStore.getState().syncTimerToStorage();
    expect(useSessionStore.getState().timerRemainingSeconds).toBe(4);
    expect(useSessionStore.getState().timerRunning).toBe(true);
    expect(setItemSpy).toHaveBeenCalledTimes(2);

    fakeNow = 107_600;
    useSessionStore.getState().pauseTimer();
    expect(useSessionStore.getState().timerRunning).toBe(false);
    expect(useSessionStore.getState().timerEndsAt).toBeNull();
    expect(useSessionStore.getState().timerRemainingSeconds).toBe(3);
    expect(setItemSpy).toHaveBeenCalledTimes(3);

    useSessionStore.getState().pauseTimer();
    expect(setItemSpy).toHaveBeenCalledTimes(3);

    useSessionStore.getState().startTimer();
    expect(setItemSpy).toHaveBeenCalledTimes(4);
    fakeNow = 110_600;
    useSessionStore.getState().tickTimer(fakeNow);
    expect(useSessionStore.getState().timerRemainingSeconds).toBe(0);
    expect(useSessionStore.getState().timerRunning).toBe(false);
    expect(useSessionStore.getState().timerEndsAt).toBeNull();
    expect(setItemSpy).toHaveBeenCalledTimes(5);
  });

  it('stops a running timer cleanly and persists zero when syncTimerToStorage reaches or passes timerEndsAt', () => {
    const setItemSpy = vi.spyOn(Storage.prototype, 'setItem');
    let fakeNow = 200_000;
    vi.spyOn(Date, 'now').mockImplementation(() => fakeNow);

    // 1. Exact boundary (Date.now() === timerEndsAt)
    useSessionStore.getState().resetTimer(5);
    useSessionStore.getState().startTimer();
    setItemSpy.mockClear();

    fakeNow = 205_000;
    useSessionStore.getState().syncTimerToStorage();

    expect(useSessionStore.getState().timerRemainingSeconds).toBe(0);
    expect(useSessionStore.getState().timerRunning).toBe(false);
    expect(useSessionStore.getState().timerEndsAt).toBeNull();
    expect(setItemSpy).toHaveBeenCalledTimes(1);

    const exactBoundaryStored = JSON.parse(
      localStorage.getItem(SESSION_STORAGE_KEY) ?? '{}',
    ) as { state?: Record<string, unknown> };

    expect(exactBoundaryStored.state?.['timerRemainingSeconds']).toBe(0);
    expect(exactBoundaryStored.state).not.toHaveProperty('timerEndsAt');
    expect(exactBoundaryStored.state).not.toHaveProperty('timerRunning');

    // 2. Past expiry (Date.now() > timerEndsAt)
    useSessionStore.getState().resetTimer(5);
    useSessionStore.getState().startTimer();
    setItemSpy.mockClear();

    fakeNow = 212_400;
    useSessionStore.getState().syncTimerToStorage();

    expect(useSessionStore.getState().timerRemainingSeconds).toBe(0);
    expect(useSessionStore.getState().timerRunning).toBe(false);
    expect(useSessionStore.getState().timerEndsAt).toBeNull();
    expect(setItemSpy).toHaveBeenCalledTimes(1);

    // 3. Before expiry keeps running and flushes storage even when integer seconds match tickTimer
    useSessionStore.getState().resetTimer(10);
    useSessionStore.getState().startTimer();
    fakeNow = 215_400;
    useSessionStore.getState().tickTimer(fakeNow);
    setItemSpy.mockClear();

    expect(useSessionStore.getState().timerRemainingSeconds).toBe(7);
    expect(useSessionStore.getState().timerRunning).toBe(true);

    useSessionStore.getState().syncTimerToStorage();

    expect(useSessionStore.getState().timerRemainingSeconds).toBe(7);
    expect(useSessionStore.getState().timerRunning).toBe(true);
    expect(useSessionStore.getState().timerEndsAt).toBe(222_400);
    expect(setItemSpy).toHaveBeenCalledTimes(1);

    const midCountdownStored = JSON.parse(
      localStorage.getItem(SESSION_STORAGE_KEY) ?? '{}',
    ) as { state?: Record<string, unknown> };

    expect(midCountdownStored.state?.['timerRemainingSeconds']).toBe(7);

    // 4. Defensive repair for inconsistent zero-remaining running state and no-op on stopped timer
    useSessionStore.setState({
      timerRemainingSeconds: 0,
      timerRunning: true,
      timerEndsAt: null,
    });
    useSessionStore.getState().syncTimerToStorage();

    expect(useSessionStore.getState().timerRemainingSeconds).toBe(0);
    expect(useSessionStore.getState().timerRunning).toBe(false);
    expect(useSessionStore.getState().timerEndsAt).toBeNull();

    useSessionStore.getState().resetTimer(42);
    useSessionStore.getState().syncTimerToStorage();

    expect(useSessionStore.getState().timerRemainingSeconds).toBe(42);
    expect(useSessionStore.getState().timerRunning).toBe(false);
    expect(useSessionStore.getState().timerEndsAt).toBeNull();
  });

  it('assigns fair catch-up gamesOffset when a paused player returns after locked rounds', () => {
    for (const match of useSessionStore.getState().rounds[0]?.matches ?? []) {
      useSessionStore.getState().recordMatchScore(0, match.matchId, 21, 16);
    }

    useSessionStore.getState().togglePlayerActive('p2');

    for (let r = 1; r <= 2; r += 1) {
      for (const match of useSessionStore.getState().rounds[r]?.matches ?? []) {
        useSessionStore.getState().recordMatchScore(r, match.matchId, 21, 14);
      }
    }

    // Active players played 2..3 games in locked rounds 0..2 while p2 played 1
    useSessionStore.getState().togglePlayerActive('p2');
    const afterReturn = useSessionStore.getState();
    const returnedP2 = afterReturn.players.find((p) => p.id === 'p2');

    expect(returnedP2?.active).toBe(true);
    expect(returnedP2?.gamesOffset).toBeGreaterThanOrEqual(1);

    const fairness = evaluateFairness(
      afterReturn.players,
      afterReturn.rounds,
      afterReturn.config.mode,
    );

    expect(fairness.gamesSpread).toBeLessThanOrEqual(1);
    expect(fairness.hasIntraRoundDuplicate).toBe(false);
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

  it('increments transient timerResetSeq on resetTimer(0) without persisting it', async () => {
    useSessionStore.setState({
      timerRemainingSeconds: 0,
      timerRunning: false,
      timerEndsAt: null,
    });

    const initialSeq = useSessionStore.getState().timerResetSeq;

    useSessionStore.getState().resetTimer(0);

    const firstResetState = useSessionStore.getState();

    expect(firstResetState.timerRemainingSeconds).toBe(0);
    expect(firstResetState.timerRunning).toBe(false);
    expect(firstResetState.timerResetSeq).toBe(initialSeq + 1);

    useSessionStore.getState().resetTimer(0);

    const secondResetState = useSessionStore.getState();

    expect(secondResetState.timerRemainingSeconds).toBe(0);
    expect(secondResetState.timerResetSeq).toBe(initialSeq + 2);

    const rawStored = localStorage.getItem(SESSION_STORAGE_KEY);

    expect(rawStored).not.toBeNull();
    expect(rawStored).not.toContain('timerResetSeq');

    useSessionStore.setState({
      ...createInitialSessionState(),
      timerResetSeq: 99,
    });
    await useSessionStore.persist.rehydrate();

    expect(useSessionStore.getState().timerResetSeq).toBe(0);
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

  it('sets addPlayer joinedAtRound to lockedRounds.length and unlocks accidental future round scores on clear', () => {
    // Viewing round 0 with round 0 scored yields lockedRounds.length === 1
    const r0m0 = useSessionStore.getState().rounds[0]?.matches[0];

    if (r0m0) {
      useSessionStore.getState().recordMatchScore(0, r0m0.matchId, 21, 15);
    }

    useSessionStore.getState().addPlayer('Joined After R0');
    const joinedAfterR0 = useSessionStore
      .getState()
      .players.find((p) => p.name === 'Joined After R0');

    expect(joinedAfterR0?.joinedAtRound).toBe(1);

    // Move to round 5 without playing rounds 1..4: lockedRounds.length is still 1
    useSessionStore.getState().setRound(5);
    useSessionStore.getState().addPlayer('Joined Viewing R5');
    const joinedViewingR5 = useSessionStore
      .getState()
      .players.find((p) => p.name === 'Joined Viewing R5');

    expect(joinedViewingR5?.joinedAtRound).toBe(1);

    useSessionStore.getState().setRound(0);
    const futureMatches = useSessionStore.getState().rounds[4]?.matches ?? [];

    expect(futureMatches.length).toBeGreaterThanOrEqual(2);

    const f0 = futureMatches[0];
    const f1 = futureMatches[1];

    if (!f0 || !f1) {
      return;
    }

    useSessionStore.getState().recordMatchScore(4, f0.matchId, 21, 10);
    useSessionStore.getState().recordMatchScore(4, f1.matchId, 21, 12);
    expect(useSessionStore.getState().playedRoundIndices).toEqual([0, 4]);

    // Clearing only the first match keeps round 4 locked because second match still has a score
    useSessionStore.getState().clearMatchScore(4, f0.matchId);
    expect(useSessionStore.getState().playedRoundIndices).toEqual([0, 4]);

    // Clearing the remaining match unlocks future round 4 while preserving played round 0
    useSessionStore.getState().clearMatchScore(4, f1.matchId);
    expect(useSessionStore.getState().playedRoundIndices).toEqual([0]);
    expect(
      getLockedRoundsCount(
        useSessionStore.getState().rounds,
        useSessionStore.getState().playedRoundIndices,
      ),
    ).toBe(1);

    // Jumping directly to unplayed round 4 via setRound(4) still unlocks it when its score is cleared
    useSessionStore.getState().setRound(4);
    useSessionStore.getState().recordMatchScore(4, f0.matchId, 21, 16);
    expect(useSessionStore.getState().playedRoundIndices).toEqual([0, 4]);
    useSessionStore.getState().clearMatchScore(4, f0.matchId);
    expect(useSessionStore.getState().playedRoundIndices).toEqual([0]);

    // Sequential arrival via nextRound() keeps the departed/sequential round locked when cleared
    useSessionStore.getState().setRound(0);
    useSessionStore.getState().nextRound();
    const r1m0 = useSessionStore.getState().rounds[1]?.matches[0];

    expect(r1m0).toBeDefined();

    if (!r1m0) {
      return;
    }

    useSessionStore.getState().recordMatchScore(1, r1m0.matchId, 21, 17);
    useSessionStore.getState().clearMatchScore(1, r1m0.matchId);
    expect(useSessionStore.getState().playedRoundIndices).toEqual([0, 1]);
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

  it('strips bidi and control characters in player actions and validates persisted player numbers and round IDs', async () => {
    const dirtyAddName = '\u202e高橋 美咲\u0007 🏸\n\u2066';
    const dirtyEditName = '\u0000\u200f佐藤\u007f 健太 🏸\u202e';

    useSessionStore.getState().addPlayer(dirtyAddName, 'A');
    const added = useSessionStore.getState().players.at(-1);

    expect(added?.name).toBe('高橋 美咲 🏸');

    useSessionStore.getState().updatePlayer('p1', { name: dirtyEditName });

    expect(
      useSessionStore.getState().players.find((p) => p.id === 'p1')?.name,
    ).toBe('佐藤 健太 🏸');

    localStorage.setItem(
      SESSION_STORAGE_KEY,
      JSON.stringify({
        version: 0,
        state: {
          players: [
            { id: 'p1', number: 1, name: 'A', tier: 'B', active: true },
            { id: 'p2', number: 1, name: 'B', tier: 'B', active: true },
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
          nextPlayerSeq: 3,
          playedRoundIndices: [],
        },
      }),
    );

    await useSessionStore.persist.rehydrate();

    expect(useSessionStore.getState().players).toHaveLength(8);

    localStorage.setItem(
      SESSION_STORAGE_KEY,
      JSON.stringify({
        version: 0,
        state: {
          players: [
            {
              id: 'p1',
              number: 1,
              name: '\u202e鈴木\u001f 蓮 🏸',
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
                  teamA: { playerIds: ['p1', 'ghost_99'] },
                  teamB: { playerIds: ['p3', 'p4'] },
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

    const rehydrated = useSessionStore.getState();

    expect(rehydrated.players[0]?.name).toBe('鈴木 蓮 🏸');
    expect(rehydrated.rounds).toHaveLength(2);
    expect(rehydrated.rounds[0]?.matches[0]?.teamA.playerIds).not.toContain(
      'ghost_99',
    );
    expect(rehydrated.playedRoundIndices).toEqual([]);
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

  it('resets joinedAtRound, gamesOffset, and currentRoundIndex on mode switch while preserving post-switch fairness', () => {
    for (let r = 0; r < 2; r += 1) {
      for (const match of useSessionStore.getState().rounds[r]?.matches ?? []) {
        useSessionStore.getState().recordMatchScore(r, match.matchId, 21, 16);
      }
    }

    useSessionStore.getState().setRound(3);
    useSessionStore.getState().addPlayer('途中参加', 'A');
    useSessionStore.getState().togglePlayerActive('p2');

    for (const match of useSessionStore.getState().rounds[2]?.matches ?? []) {
      useSessionStore.getState().recordMatchScore(2, match.matchId, 21, 18);
    }

    useSessionStore.getState().togglePlayerActive('p2');

    const beforeSwitch = useSessionStore.getState();
    const lateBefore = beforeSwitch.players.find((p) => p.name === '途中参加');
    const returnedBefore = beforeSwitch.players.find((p) => p.id === 'p2');

    expect(beforeSwitch.currentRoundIndex).toBe(3);
    expect(lateBefore?.joinedAtRound).toBe(2);
    expect(lateBefore?.gamesOffset).toBeGreaterThanOrEqual(2);
    expect(returnedBefore?.gamesOffset).toBeGreaterThanOrEqual(1);

    useSessionStore.getState().updateSetup({ mode: 'singles' });

    const afterSwitch = useSessionStore.getState();

    expect(afterSwitch.config.mode).toBe('singles');
    expect(afterSwitch.currentRoundIndex).toBe(0);
    expect(afterSwitch.playedRoundIndices).toEqual([]);

    for (const player of afterSwitch.players) {
      expect(player.joinedAtRound).toBeUndefined();
      expect(player.gamesOffset).toBeUndefined();
      expect('joinedAtRound' in player).toBe(false);
      expect('gamesOffset' in player).toBe(false);
    }

    const fairness = evaluateFairness(
      afterSwitch.players,
      afterSwitch.rounds,
      afterSwitch.config.mode,
    );

    expect(fairness.gamesSpread).toBeLessThanOrEqual(1);
    expect(fairness.maxGames - fairness.minGames).toBeLessThanOrEqual(1);
    expect(fairness.hasIntraRoundDuplicate).toBe(false);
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

  it('cleans up late-joiner joinedAtRound and gamesOffset when clearMatchScore unlocks a jumped future round without bench-starving on reshuffle', () => {
    // 1. Unlocking back to 0 locked rounds strips joinedAtRound and gamesOffset completely
    useSessionStore.getState().setRound(4);
    const jumpedMatch = useSessionStore.getState().rounds[4]?.matches[0];

    expect(jumpedMatch).toBeDefined();

    if (!jumpedMatch) {
      return;
    }

    useSessionStore.getState().recordMatchScore(4, jumpedMatch.matchId, 21, 15);
    useSessionStore.getState().addPlayer('Jumped Late');

    const beforeClear = useSessionStore
      .getState()
      .players.find((p) => p.name === 'Jumped Late');

    expect(beforeClear?.joinedAtRound).toBe(5);
    expect(beforeClear?.gamesOffset).toBe(5);

    useSessionStore.getState().clearMatchScore(4, jumpedMatch.matchId);

    const afterUnlockZero = useSessionStore.getState();
    const cleanedZero = afterUnlockZero.players.find(
      (p) => p.name === 'Jumped Late',
    );

    expect(afterUnlockZero.playedRoundIndices).toEqual([]);
    expect(
      getLockedRoundsCount(
        afterUnlockZero.rounds,
        afterUnlockZero.playedRoundIndices,
      ),
    ).toBe(0);
    expect(cleanedZero?.joinedAtRound).toBeUndefined();
    expect(cleanedZero?.gamesOffset).toBeUndefined();
    expect(cleanedZero ? 'joinedAtRound' in cleanedZero : true).toBe(false);
    expect(cleanedZero ? 'gamesOffset' in cleanedZero : true).toBe(false);

    useSessionStore.getState().reshuffle();
    const postZeroReshuffle = useSessionStore.getState();
    const zeroFairness = evaluateFairness(
      postZeroReshuffle.players,
      postZeroReshuffle.rounds,
      postZeroReshuffle.config.mode,
    );

    expect(zeroFairness.maxGames - zeroFairness.minGames).toBeLessThanOrEqual(
      1,
    );

    // 2. Unlocking from 5 locked rounds back to 1 locked round clamps joinedAtRound to 1 and recomputes gamesOffset from round 0
    useSessionStore.getState().resetSession();
    const r0m0 = useSessionStore.getState().rounds[0]?.matches[0];

    if (r0m0) {
      useSessionStore.getState().recordMatchScore(0, r0m0.matchId, 21, 14);
    }

    useSessionStore.getState().setRound(4);
    const r4m0 = useSessionStore.getState().rounds[4]?.matches[0];

    expect(r4m0).toBeDefined();

    if (!r4m0) {
      return;
    }

    useSessionStore.getState().recordMatchScore(4, r4m0.matchId, 21, 12);
    useSessionStore.getState().addPlayer('Partial Unlock Late');

    const beforePartialClear = useSessionStore
      .getState()
      .players.find((p) => p.name === 'Partial Unlock Late');

    expect(beforePartialClear?.joinedAtRound).toBe(5);
    expect(beforePartialClear?.gamesOffset).toBe(5);

    useSessionStore.getState().clearMatchScore(4, r4m0.matchId);

    const afterPartialUnlock = useSessionStore.getState();
    const cleanedPartial = afterPartialUnlock.players.find(
      (p) => p.name === 'Partial Unlock Late',
    );

    expect(afterPartialUnlock.playedRoundIndices).toEqual([0]);
    expect(cleanedPartial?.joinedAtRound).toBe(1);
    expect(cleanedPartial?.gamesOffset).toBe(1);

    useSessionStore.getState().reshuffle();
    const postPartialReshuffle = useSessionStore.getState();
    const partialFairness = evaluateFairness(
      postPartialReshuffle.players,
      postPartialReshuffle.rounds,
      postPartialReshuffle.config.mode,
    );

    expect(partialFairness.gamesSpread).toBeLessThanOrEqual(1);
    expect(partialFairness.minGames).toBeGreaterThanOrEqual(7);
  });

  it('strips unpaused player join metadata when clearMatchScore unlocks future rounds back to 0 locked rounds', () => {
    useSessionStore.getState().updateSetup({ playerCount: 9 });
    useSessionStore.getState().togglePlayerActive('p1');
    useSessionStore.getState().setRound(4);
    const jumpedMatch = useSessionStore.getState().rounds[4]?.matches[0];

    expect(jumpedMatch).toBeDefined();

    if (!jumpedMatch) {
      return;
    }

    useSessionStore.getState().recordMatchScore(4, jumpedMatch.matchId, 21, 15);
    useSessionStore.getState().togglePlayerActive('p1');

    const beforeZeroClear = useSessionStore
      .getState()
      .players.find((p) => p.id === 'p1');

    expect(beforeZeroClear?.active).toBe(true);
    expect(beforeZeroClear?.joinedAtRound).toBe(5);
    expect(beforeZeroClear?.gamesOffset).toBe(5);

    useSessionStore.getState().clearMatchScore(4, jumpedMatch.matchId);

    const afterUnlockZero = useSessionStore.getState();
    const cleanedZero = afterUnlockZero.players.find((p) => p.id === 'p1');

    expect(afterUnlockZero.playedRoundIndices).toEqual([]);
    expect(
      getLockedRoundsCount(
        afterUnlockZero.rounds,
        afterUnlockZero.playedRoundIndices,
      ),
    ).toBe(0);
    expect(cleanedZero?.joinedAtRound).toBeUndefined();
    expect(cleanedZero?.gamesOffset).toBeUndefined();
    expect(cleanedZero ? 'joinedAtRound' in cleanedZero : true).toBe(false);
    expect(cleanedZero ? 'gamesOffset' in cleanedZero : true).toBe(false);

    useSessionStore.getState().reshuffle();
    const postZeroReshuffle = useSessionStore.getState();
    const zeroStats = calculatePlayerStats(
      postZeroReshuffle.players,
      postZeroReshuffle.rounds,
    );
    const p1ZeroStats = zeroStats.find((s) => s.playerId === 'p1');
    const zeroFairness = evaluateFairness(
      postZeroReshuffle.players,
      postZeroReshuffle.rounds,
      postZeroReshuffle.config.mode,
    );

    expect(zeroFairness.gamesSpread).toBeLessThanOrEqual(1);
    expect(zeroFairness.maxGames - zeroFairness.minGames).toBeLessThanOrEqual(
      1,
    );
    expect(zeroFairness.minGames).toBeGreaterThanOrEqual(8);
    expect(p1ZeroStats?.gamesScheduled).toBeGreaterThanOrEqual(8);
  });

  it('strips unpaused player join metadata on partial unlock when recomputedOffset is 0', () => {
    const r0m0Played = useSessionStore.getState().rounds[0]?.matches[0];

    expect(r0m0Played).toBeDefined();

    if (!r0m0Played) {
      return;
    }

    useSessionStore.getState().recordMatchScore(0, r0m0Played.matchId, 21, 14);
    useSessionStore.getState().togglePlayerActive('p1');
    useSessionStore.getState().setRound(4);
    const r4m0Played = useSessionStore.getState().rounds[4]?.matches[0];

    expect(r4m0Played).toBeDefined();

    if (!r4m0Played) {
      return;
    }

    useSessionStore.getState().recordMatchScore(4, r4m0Played.matchId, 21, 12);
    useSessionStore.getState().togglePlayerActive('p1');

    const beforePlayedUnlock = useSessionStore
      .getState()
      .players.find((p) => p.id === 'p1');

    expect(beforePlayedUnlock?.joinedAtRound).toBe(5);
    expect(beforePlayedUnlock?.gamesOffset).toBe(2);

    useSessionStore.getState().clearMatchScore(4, r4m0Played.matchId);

    const afterPlayedUnlock = useSessionStore.getState();
    const cleanedPlayed = afterPlayedUnlock.players.find((p) => p.id === 'p1');

    expect(afterPlayedUnlock.playedRoundIndices).toEqual([0]);
    expect(cleanedPlayed?.joinedAtRound).toBeUndefined();
    expect(cleanedPlayed?.gamesOffset).toBeUndefined();
    expect(cleanedPlayed ? 'joinedAtRound' in cleanedPlayed : true).toBe(false);
    expect(cleanedPlayed ? 'gamesOffset' in cleanedPlayed : true).toBe(false);

    useSessionStore.getState().addPlayer('After Unlock');
    const postPlayedRosterChange = useSessionStore.getState();
    const playedStats = calculatePlayerStats(
      postPlayedRosterChange.players,
      postPlayedRosterChange.rounds,
    );
    const p1Stats = playedStats.find((s) => s.playerId === 'p1');
    const playedFairness = evaluateFairness(
      postPlayedRosterChange.players,
      postPlayedRosterChange.rounds,
      postPlayedRosterChange.config.mode,
    );

    expect(playedFairness.gamesSpread).toBeLessThanOrEqual(1);
    expect(playedFairness.minGames).toBe(8);
    expect(
      playedFairness.maxGames - playedFairness.minGames,
    ).toBeLessThanOrEqual(1);
    expect(p1Stats?.gamesScheduled).toBe(9);
  });

  it('recomputes unpaused player gamesOffset on partial unlock when the player missed remaining locked rounds', () => {
    useSessionStore.getState().updateSetup({ playerCount: 9 });
    useSessionStore.getState().togglePlayerActive('p1');

    const r0m0Missed = useSessionStore.getState().rounds[0]?.matches[0];

    expect(r0m0Missed).toBeDefined();

    if (!r0m0Missed) {
      return;
    }

    useSessionStore.getState().recordMatchScore(0, r0m0Missed.matchId, 21, 16);
    useSessionStore.getState().setRound(4);
    const r4m0Missed = useSessionStore.getState().rounds[4]?.matches[0];

    expect(r4m0Missed).toBeDefined();

    if (!r4m0Missed) {
      return;
    }

    useSessionStore.getState().recordMatchScore(4, r4m0Missed.matchId, 21, 13);
    useSessionStore.getState().togglePlayerActive('p1');

    const beforeMissedUnlock = useSessionStore
      .getState()
      .players.find((p) => p.id === 'p1');

    expect(beforeMissedUnlock?.joinedAtRound).toBe(5);
    expect(beforeMissedUnlock?.gamesOffset).toBe(5);

    useSessionStore.getState().clearMatchScore(4, r4m0Missed.matchId);

    const afterMissedUnlock = useSessionStore.getState();
    const cleanedMissed = afterMissedUnlock.players.find((p) => p.id === 'p1');

    expect(afterMissedUnlock.playedRoundIndices).toEqual([0]);
    expect(cleanedMissed?.joinedAtRound).toBe(1);
    expect(cleanedMissed?.gamesOffset).toBe(1);

    useSessionStore.getState().reshuffle();
    const postMissedReshuffle = useSessionStore.getState();
    const missedStats = calculatePlayerStats(
      postMissedReshuffle.players,
      postMissedReshuffle.rounds,
    );
    const p1MissedStats = missedStats.find((s) => s.playerId === 'p1');
    const missedFairness = evaluateFairness(
      postMissedReshuffle.players,
      postMissedReshuffle.rounds,
      postMissedReshuffle.config.mode,
    );

    expect(missedFairness.gamesSpread).toBeLessThanOrEqual(1);
    expect(missedFairness.minGames).toBe(8);
    expect(p1MissedStats?.gamesScheduled).toBe(8);
  });

  it('excludes an unpaused player from baselinePlayers so co-occurring late joiners are not skewed on partial unlock', () => {
    useSessionStore.getState().updateSetup({
      mode: 'singles',
      playerCount: 4,
      courtCount: 1,
    });

    const singlesR0 = useSessionStore.getState().rounds[0];
    const singlesR0Match = singlesR0?.matches[0];
    const restingId = singlesR0?.restingPlayerIds[0];

    expect(singlesR0Match).toBeDefined();
    expect(restingId).toBeDefined();

    if (!singlesR0Match || !restingId) {
      return;
    }

    useSessionStore
      .getState()
      .recordMatchScore(0, singlesR0Match.matchId, 21, 17);
    useSessionStore.getState().togglePlayerActive(restingId);
    useSessionStore.getState().setRound(4);
    const singlesR4Match = useSessionStore.getState().rounds[4]?.matches[0];

    expect(singlesR4Match).toBeDefined();

    if (!singlesR4Match) {
      return;
    }

    useSessionStore
      .getState()
      .recordMatchScore(4, singlesR4Match.matchId, 21, 11);
    useSessionStore.getState().togglePlayerActive(restingId);

    // Pause all other original players so only the inflated unpaused player would remain active in baselinePlayers
    for (const p of useSessionStore.getState().players) {
      if (p.id !== restingId && p.active) {
        useSessionStore.getState().togglePlayerActive(p.id);
      }
    }

    useSessionStore.getState().addPlayer('Co-occurring Late');

    const beforeClearState = useSessionStore.getState();
    const beforeClearResting = beforeClearState.players.find(
      (p) => p.id === restingId,
    );
    const beforeClearLate = beforeClearState.players.find(
      (p) => p.name === 'Co-occurring Late',
    );

    expect(beforeClearResting?.active).toBe(true);
    expect(beforeClearResting?.joinedAtRound).toBe(5);
    expect(beforeClearResting?.gamesOffset).toBeGreaterThan(0);
    expect(beforeClearLate?.joinedAtRound).toBe(5);
    expect(beforeClearLate?.gamesOffset).toBeGreaterThan(0);

    useSessionStore.getState().clearMatchScore(4, singlesR4Match.matchId);

    const afterSkewCheck = useSessionStore.getState();
    const unpausedResting = afterSkewCheck.players.find(
      (p) => p.id === restingId,
    );
    const coOccurringLate = afterSkewCheck.players.find(
      (p) => p.name === 'Co-occurring Late',
    );

    expect(unpausedResting?.joinedAtRound).toBeUndefined();
    expect(unpausedResting?.gamesOffset).toBeUndefined();
    expect(unpausedResting ? 'joinedAtRound' in unpausedResting : true).toBe(
      false,
    );
    expect(unpausedResting ? 'gamesOffset' in unpausedResting : true).toBe(
      false,
    );
    expect(coOccurringLate?.joinedAtRound).toBeUndefined();
    expect(coOccurringLate?.gamesOffset).toBeUndefined();
    expect(coOccurringLate ? 'joinedAtRound' in coOccurringLate : true).toBe(
      false,
    );
    expect(coOccurringLate ? 'gamesOffset' in coOccurringLate : true).toBe(
      false,
    );
  });

  it('strips stale metadata for a paused-again unpaused player when clearMatchScore unlocks to 0 locked rounds', () => {
    useSessionStore.getState().togglePlayerActive('p1');
    useSessionStore.getState().setRound(4);
    const pausedAgainMatch = useSessionStore.getState().rounds[4]?.matches[0];

    expect(pausedAgainMatch).toBeDefined();

    if (!pausedAgainMatch) {
      return;
    }

    useSessionStore
      .getState()
      .recordMatchScore(4, pausedAgainMatch.matchId, 21, 15);
    useSessionStore.getState().togglePlayerActive('p1');
    useSessionStore.getState().togglePlayerActive('p1');

    const beforePausedAgainClear = useSessionStore
      .getState()
      .players.find((p) => p.id === 'p1');

    expect(beforePausedAgainClear?.active).toBe(false);
    expect(beforePausedAgainClear?.joinedAtRound).toBe(5);
    expect(beforePausedAgainClear?.gamesOffset).toBeGreaterThan(0);

    useSessionStore.getState().clearMatchScore(4, pausedAgainMatch.matchId);

    const afterPausedAgainClear = useSessionStore
      .getState()
      .players.find((p) => p.id === 'p1');

    expect(afterPausedAgainClear?.active).toBe(false);
    expect(afterPausedAgainClear?.joinedAtRound).toBeUndefined();
    expect(afterPausedAgainClear?.gamesOffset).toBeUndefined();
    expect(
      afterPausedAgainClear ? 'joinedAtRound' in afterPausedAgainClear : true,
    ).toBe(false);
    expect(
      afterPausedAgainClear ? 'gamesOffset' in afterPausedAgainClear : true,
    ).toBe(false);

    useSessionStore.getState().togglePlayerActive('p1');
    const afterReEnable = useSessionStore
      .getState()
      .players.find((p) => p.id === 'p1');

    expect(afterReEnable?.active).toBe(true);
    expect(afterReEnable?.joinedAtRound).toBeUndefined();
    expect(afterReEnable?.gamesOffset).toBeUndefined();
    expect(afterReEnable ? 'joinedAtRound' in afterReEnable : true).toBe(false);
    expect(afterReEnable ? 'gamesOffset' in afterReEnable : true).toBe(false);
  });

  it('strips stale metadata for a paused-again unpaused player on partial unlock when recomputedOffset is 0', () => {
    const r0Match = useSessionStore.getState().rounds[0]?.matches[0];

    expect(r0Match).toBeDefined();

    if (!r0Match) {
      return;
    }

    useSessionStore.getState().recordMatchScore(0, r0Match.matchId, 21, 14);
    useSessionStore.getState().togglePlayerActive('p1');
    useSessionStore.getState().setRound(4);
    const r4Match = useSessionStore.getState().rounds[4]?.matches[0];

    expect(r4Match).toBeDefined();

    if (!r4Match) {
      return;
    }

    useSessionStore.getState().recordMatchScore(4, r4Match.matchId, 21, 12);
    useSessionStore.getState().togglePlayerActive('p1');
    useSessionStore.getState().togglePlayerActive('p1');

    const beforeClearP1 = useSessionStore
      .getState()
      .players.find((p) => p.id === 'p1');

    expect(beforeClearP1?.active).toBe(false);
    expect(beforeClearP1?.joinedAtRound).toBe(5);
    expect(beforeClearP1?.gamesOffset).toBe(2);

    useSessionStore.getState().clearMatchScore(4, r4Match.matchId);

    const afterClear = useSessionStore.getState();
    const afterClearP1 = afterClear.players.find((p) => p.id === 'p1');

    expect(afterClear.playedRoundIndices).toEqual([0]);
    expect(
      getLockedRoundsCount(afterClear.rounds, afterClear.playedRoundIndices),
    ).toBe(1);
    expect(afterClearP1?.active).toBe(false);
    expect(afterClearP1?.joinedAtRound).toBeUndefined();
    expect(afterClearP1?.gamesOffset).toBeUndefined();
    expect(afterClearP1 ? 'joinedAtRound' in afterClearP1 : true).toBe(false);
    expect(afterClearP1 ? 'gamesOffset' in afterClearP1 : true).toBe(false);

    useSessionStore.getState().togglePlayerActive('p1');
    const afterReEnable = useSessionStore
      .getState()
      .players.find((p) => p.id === 'p1');

    expect(afterReEnable?.active).toBe(true);
    expect(afterReEnable?.joinedAtRound).toBeUndefined();
    expect(afterReEnable?.gamesOffset).toBeUndefined();
    expect(afterReEnable ? 'joinedAtRound' in afterReEnable : true).toBe(false);
    expect(afterReEnable ? 'gamesOffset' in afterReEnable : true).toBe(false);
  });

  it('clamps and recomputes metadata for a paused-again unpaused player on partial unlock when recomputedOffset is positive', () => {
    useSessionStore.getState().updateSetup({ playerCount: 9 });
    useSessionStore.getState().togglePlayerActive('p1');

    const r0Match = useSessionStore.getState().rounds[0]?.matches[0];

    expect(r0Match).toBeDefined();

    if (!r0Match) {
      return;
    }

    useSessionStore.getState().recordMatchScore(0, r0Match.matchId, 21, 16);
    useSessionStore.getState().setRound(4);
    const r4Match = useSessionStore.getState().rounds[4]?.matches[0];

    expect(r4Match).toBeDefined();

    if (!r4Match) {
      return;
    }

    useSessionStore.getState().recordMatchScore(4, r4Match.matchId, 21, 13);
    useSessionStore.getState().togglePlayerActive('p1');
    useSessionStore.getState().togglePlayerActive('p1');

    const beforeClearP1 = useSessionStore
      .getState()
      .players.find((p) => p.id === 'p1');

    expect(beforeClearP1?.active).toBe(false);
    expect(beforeClearP1?.joinedAtRound).toBe(5);
    expect(beforeClearP1?.gamesOffset).toBe(5);

    useSessionStore.getState().clearMatchScore(4, r4Match.matchId);

    const afterClear = useSessionStore.getState();
    const afterClearP1 = afterClear.players.find((p) => p.id === 'p1');

    expect(afterClear.playedRoundIndices).toEqual([0]);
    expect(
      getLockedRoundsCount(afterClear.rounds, afterClear.playedRoundIndices),
    ).toBe(1);
    expect(afterClearP1?.active).toBe(false);
    expect(afterClearP1?.joinedAtRound).toBe(1);
    expect(afterClearP1?.gamesOffset).toBe(1);

    useSessionStore.getState().togglePlayerActive('p1');
    const afterReEnable = useSessionStore.getState();
    const reEnabledP1 = afterReEnable.players.find((p) => p.id === 'p1');
    const fairness = evaluateFairness(
      afterReEnable.players,
      afterReEnable.rounds,
      afterReEnable.config.mode,
    );
    const p1Stats = calculatePlayerStats(
      afterReEnable.players,
      afterReEnable.rounds,
    ).find((s) => s.playerId === 'p1');

    expect(reEnabledP1?.active).toBe(true);
    expect(reEnabledP1?.joinedAtRound).toBe(1);
    expect(reEnabledP1?.gamesOffset).toBe(1);
    expect(fairness.gamesSpread).toBeLessThanOrEqual(1);
    expect(fairness.minGames).toBe(8);
    expect(p1Stats?.gamesScheduled).toBe(8);
  });

  it('preserves legitimate earlier unpause offset when clearMatchScore unlocks only later jumped rounds', () => {
    useSessionStore.getState().updateSetup({ playerCount: 9 });
    useSessionStore.getState().togglePlayerActive('p1');

    const earlyR0 = useSessionStore.getState().rounds[0]?.matches[0];

    expect(earlyR0).toBeDefined();

    if (!earlyR0) {
      return;
    }

    useSessionStore.getState().recordMatchScore(0, earlyR0.matchId, 21, 15);
    useSessionStore.getState().togglePlayerActive('p1');

    const earlyR1 = useSessionStore.getState().rounds[1]?.matches[0];

    expect(earlyR1).toBeDefined();

    if (!earlyR1) {
      return;
    }

    useSessionStore.getState().recordMatchScore(1, earlyR1.matchId, 21, 18);

    useSessionStore.getState().setRound(5);
    const jumpedR5 = useSessionStore.getState().rounds[5]?.matches[0];

    expect(jumpedR5).toBeDefined();

    if (!jumpedR5) {
      return;
    }

    useSessionStore.getState().recordMatchScore(5, jumpedR5.matchId, 21, 10);
    useSessionStore.getState().addPlayer('Later Joiner');
    useSessionStore.getState().clearMatchScore(5, jumpedR5.matchId);

    const afterEarlierPreserved = useSessionStore.getState();
    const earlierP1 = afterEarlierPreserved.players.find((p) => p.id === 'p1');
    const laterJoiner = afterEarlierPreserved.players.find(
      (p) => p.name === 'Later Joiner',
    );

    expect(afterEarlierPreserved.playedRoundIndices).toEqual([0, 1]);
    expect(earlierP1?.joinedAtRound).toBe(1);
    expect(earlierP1?.gamesOffset).toBe(1);
    expect(laterJoiner?.joinedAtRound).toBe(2);
    // With 9 active players on 2 courts (8 slots), one baseline player rests in Round 1, yielding minActiveEffective = 1
    expect(laterJoiner?.gamesOffset).toBe(1);
  });

  it('recomputes unpaused player metadata when clearMatchScore unlocks a future round from a rewound tab', () => {
    useSessionStore.getState().updateSetup({ playerCount: 9 });
    useSessionStore.getState().togglePlayerActive('p1');

    const r0Match = useSessionStore.getState().rounds[0]?.matches[0];

    expect(r0Match).toBeDefined();

    if (!r0Match) {
      return;
    }

    useSessionStore.getState().recordMatchScore(0, r0Match.matchId, 21, 15);
    useSessionStore.getState().setRound(1);
    const r1Match = useSessionStore.getState().rounds[1]?.matches[0];

    expect(r1Match).toBeDefined();

    if (!r1Match) {
      return;
    }

    useSessionStore.getState().recordMatchScore(1, r1Match.matchId, 21, 14);
    useSessionStore.getState().togglePlayerActive('p1');

    const beforeClearP1 = useSessionStore
      .getState()
      .players.find((p) => p.id === 'p1');

    expect(beforeClearP1?.active).toBe(true);
    expect(beforeClearP1?.joinedAtRound).toBe(2);
    expect(beforeClearP1?.gamesOffset).toBe(2);

    useSessionStore.getState().setRound(0);
    useSessionStore.getState().clearMatchScore(1, r1Match.matchId);

    const afterClear = useSessionStore.getState();
    const afterClearP1 = afterClear.players.find((p) => p.id === 'p1');

    expect(afterClear.currentRoundIndex).toBe(0);
    expect(afterClear.playedRoundIndices).toEqual([0]);
    expect(
      getLockedRoundsCount(afterClear.rounds, afterClear.playedRoundIndices),
    ).toBe(1);
    expect(afterClearP1?.joinedAtRound).toBe(1);
    expect(afterClearP1?.gamesOffset).toBe(1);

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

    expect(fairness.gamesSpread).toBeLessThanOrEqual(1);
    expect(fairness.minGames).toBe(8);
    expect(p1Stats?.gamesScheduled).toBe(8);
  });

  it('recomputes then strips unpaused player metadata across cascading multi-step unlocks (R6 -> R3 -> R0)', () => {
    useSessionStore.getState().updateSetup({ playerCount: 9 });
    useSessionStore.getState().togglePlayerActive('p1');

    useSessionStore.getState().setRound(3);
    const r3Match = useSessionStore.getState().rounds[3]?.matches[0];

    expect(r3Match).toBeDefined();

    if (!r3Match) {
      return;
    }

    useSessionStore.getState().recordMatchScore(3, r3Match.matchId, 21, 16);

    useSessionStore.getState().setRound(6);
    const r6Match = useSessionStore.getState().rounds[6]?.matches[0];

    expect(r6Match).toBeDefined();

    if (!r6Match) {
      return;
    }

    useSessionStore.getState().recordMatchScore(6, r6Match.matchId, 21, 12);
    useSessionStore.getState().togglePlayerActive('p1');

    const beforeClearP1 = useSessionStore
      .getState()
      .players.find((p) => p.id === 'p1');

    expect(beforeClearP1?.active).toBe(true);
    expect(beforeClearP1?.joinedAtRound).toBe(7);
    expect(beforeClearP1?.gamesOffset).toBe(7);

    useSessionStore.getState().setRound(0);

    // Step 1: unlock R6 back to R3 (4 locked rounds)
    useSessionStore.getState().clearMatchScore(6, r6Match.matchId);
    const afterR6Clear = useSessionStore.getState();
    const afterR6P1 = afterR6Clear.players.find((p) => p.id === 'p1');

    expect(afterR6Clear.playedRoundIndices).toEqual([3]);
    expect(
      getLockedRoundsCount(
        afterR6Clear.rounds,
        afterR6Clear.playedRoundIndices,
      ),
    ).toBe(4);
    expect(afterR6P1?.joinedAtRound).toBe(4);
    expect(afterR6P1?.gamesOffset).toBe(4);

    // Step 2: unlock R3 back to 0 locked rounds
    useSessionStore.getState().clearMatchScore(3, r3Match.matchId);
    const afterR3Clear = useSessionStore.getState();
    const afterR3P1 = afterR3Clear.players.find((p) => p.id === 'p1');

    expect(afterR3Clear.playedRoundIndices).toEqual([]);
    expect(
      getLockedRoundsCount(
        afterR3Clear.rounds,
        afterR3Clear.playedRoundIndices,
      ),
    ).toBe(0);
    expect(afterR3P1?.joinedAtRound).toBeUndefined();
    expect(afterR3P1?.gamesOffset).toBeUndefined();
    expect(afterR3P1 ? 'joinedAtRound' in afterR3P1 : true).toBe(false);
    expect(afterR3P1 ? 'gamesOffset' in afterR3P1 : true).toBe(false);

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

    expect(fairness.gamesSpread).toBeLessThanOrEqual(1);
    expect(fairness.maxGames - fairness.minGames).toBeLessThanOrEqual(1);
    expect(fairness.minGames).toBe(8);
    expect(p1Stats?.gamesScheduled).toBeGreaterThanOrEqual(8);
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

  it('resets running and paused timer state on modeChanged and clears preLockTailStash after prior locked rounds', () => {
    let fakeNow = 10_000;
    vi.spyOn(Date, 'now').mockImplementation(() => fakeNow);

    // Running timer resets cleanly on modeChanged
    useSessionStore.getState().setTimerEnabled(true);
    useSessionStore.getState().startTimer();
    fakeNow = 25_000;
    useSessionStore.getState().tickTimer(fakeNow);

    expect(useSessionStore.getState().timerRunning).toBe(true);
    expect(useSessionStore.getState().timerEndsAt).not.toBeNull();
    expect(useSessionStore.getState().timerRemainingSeconds).toBe(585);

    useSessionStore.getState().updateSetup({ mode: 'singles' });

    expect(useSessionStore.getState().timerRunning).toBe(false);
    expect(useSessionStore.getState().timerEndsAt).toBeNull();
    expect(useSessionStore.getState().timerRemainingSeconds).toBe(600);

    // Paused mid-countdown timer also resets to nextTimerSeconds on modeChanged
    useSessionStore.getState().startTimer();
    fakeNow = 40_000;
    useSessionStore.getState().pauseTimer();

    expect(useSessionStore.getState().timerRunning).toBe(false);
    expect(useSessionStore.getState().timerRemainingSeconds).toBe(585);

    useSessionStore.getState().updateSetup({ mode: 'doubles' });

    expect(useSessionStore.getState().timerRunning).toBe(false);
    expect(useSessionStore.getState().timerEndsAt).toBeNull();
    expect(useSessionStore.getState().timerRemainingSeconds).toBe(600);

    // Pre-lock stash created before locking Round 0 must not resurrect after score lock + mode switch
    useSessionStore.getState().resetSession();
    useSessionStore
      .getState()
      .updatePlayer('p8', { name: 'Stashed Score Eight', tier: 'A' });
    useSessionStore.getState().updateSetup({ playerCount: 6 });

    const r0m0 = useSessionStore.getState().rounds[0]?.matches[0];

    if (r0m0) {
      useSessionStore.getState().recordMatchScore(0, r0m0.matchId, 21, 15);
    }

    useSessionStore.getState().updateSetup({ mode: 'singles', playerCount: 8 });
    expect(
      useSessionStore
        .getState()
        .players.some((p) => p.name === 'Stashed Score Eight'),
    ).toBe(false);

    // Pre-lock stash created before nextRound() lock also clears on mode switch
    useSessionStore.getState().resetSession();
    useSessionStore
      .getState()
      .updatePlayer('p8', { name: 'Stashed NextRound Eight', tier: 'C' });
    useSessionStore.getState().updateSetup({ playerCount: 6 });
    useSessionStore.getState().nextRound();
    useSessionStore.getState().updateSetup({ mode: 'singles' });
    useSessionStore.getState().updateSetup({ playerCount: 8 });

    expect(
      useSessionStore
        .getState()
        .players.some((p) => p.name === 'Stashed NextRound Eight'),
    ).toBe(false);
  });

  it('truncates 64-unit emoji boundary names without trailing lone high surrogates across addPlayer, updatePlayer, and persistence', async () => {
    const splitEmojiName = `${'あ'.repeat(MAX_PLAYER_NAME_LENGTH - 1)}🏸`;
    const intactEmojiName = `${'あ'.repeat(MAX_PLAYER_NAME_LENGTH - 2)}🏸X`;

    expect(truncatePlayerName(splitEmojiName)).toBe('あ'.repeat(63));
    expect(truncatePlayerName(intactEmojiName)).toBe(`${'あ'.repeat(62)}🏸`);

    useSessionStore.getState().addPlayer(splitEmojiName);
    const added = useSessionStore.getState().players.at(-1);

    expect(added?.name).toBe('あ'.repeat(63));
    expect(added?.name.charCodeAt(added.name.length - 1)).toBe(
      'あ'.charCodeAt(0),
    );

    useSessionStore.getState().updatePlayer('p1', { name: splitEmojiName });
    expect(useSessionStore.getState().players[0]?.name).toBe('あ'.repeat(63));

    useSessionStore.getState().updatePlayer('p2', { name: intactEmojiName });
    expect(useSessionStore.getState().players[1]?.name).toBe(
      `${'あ'.repeat(62)}🏸`,
    );

    localStorage.setItem(
      SESSION_STORAGE_KEY,
      JSON.stringify({
        version: 0,
        state: {
          players: [
            {
              id: 'p1',
              number: 1,
              name: splitEmojiName,
              tier: 'B',
              active: true,
            },
            {
              id: 'p2',
              number: 2,
              name: intactEmojiName,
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
          rounds: [],
          currentRoundIndex: 0,
          highlightedPlayerId: null,
          timerRemainingSeconds: 600,
          nextPlayerSeq: 3,
          playedRoundIndices: [],
        },
      }),
    );
    await useSessionStore.persist.rehydrate();

    expect(useSessionStore.getState().players[0]?.name).toBe('あ'.repeat(63));
    expect(useSessionStore.getState().players[1]?.name).toBe(
      `${'あ'.repeat(62)}🏸`,
    );
  });
});
