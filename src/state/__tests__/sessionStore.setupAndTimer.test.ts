import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { evaluateFairness } from '@/domain';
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
  createInitialSessionState,
  hasActiveSessionData,
  MAX_TARGET_ROUNDS,
  SESSION_STORAGE_KEY,
  useSessionStore,
} from '../sessionStore';

describe('sessionStore setup, navigation & timer', () => {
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
});
