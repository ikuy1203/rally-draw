import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { calculatePlayerStats, evaluateFairness, MAX_PLAYERS } from '@/domain';
import {
  MAX_PLAYER_NAME_LENGTH,
  truncatePlayerName,
} from '../playerValidation';
import {
  createInitialSessionState,
  getLockedRoundsCount,
  SESSION_STORAGE_KEY,
  useSessionStore,
} from '../sessionStore';

describe('sessionStore roster & match scores', () => {
  beforeEach(() => {
    localStorage.clear();
    useSessionStore.setState({
      ...createInitialSessionState(),
    });
  });

  afterEach(() => {
    vi.restoreAllMocks();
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
