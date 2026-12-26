import {
  ALL_COURT_IDS,
  clampRound,
  MAX_PLAYERS,
  MIN_PLAYERS_BY_MODE,
  type Player,
  regenerateRemainingRounds,
  type Round,
  type SessionConfig,
} from '@/domain';
import { formatDefaultPlayerName } from '../labels';
import {
  arraysEqual,
  clampInt,
  MAX_GAMES_OFFSET,
  MAX_SEED,
  MAX_TARGET_ROUNDS,
  MAX_TIMER_SECONDS,
  MIN_TARGET_ROUNDS,
  stripPlayerJoinMetadata,
} from '../playerValidation';
import {
  collectReferencedPlayerIds,
  collectUsedPlayerNumbers,
  computeMinNextPlayerSeq,
  createUniquePlayerId,
} from './playerSequence';
import {
  addPlayedRoundIndex,
  computeMinActiveEffectiveGames,
  getLockedRounds,
  prunePlayedRoundIndices,
} from './roundLocks';
import type { SessionStoreRuntime } from './runtime';
import type { SessionActions, SessionSet } from './types';

type SetupActionSlice = Pick<
  SessionActions,
  | 'updateSetup'
  | 'setRound'
  | 'nextRound'
  | 'prevRound'
  | 'extendRounds'
  | 'reshuffle'
>;

export function createSetupActions(
  set: SessionSet,
  runtime: SessionStoreRuntime,
): SetupActionSlice {
  return {
    updateSetup: (partial) => {
      set((state) => {
        const nextMode = partial.mode ?? state.config.mode;
        const modeChanged = nextMode !== state.config.mode;
        const priorLockedRounds = getLockedRounds(
          state.rounds,
          state.playedRoundIndices,
        );
        const hadLockedRounds = priorLockedRounds.length > 0;
        const lockedRounds = modeChanged ? [] : priorLockedRounds;

        if (hadLockedRounds || modeChanged) {
          runtime.preLockTailStash.clear();
        }

        const nextCourts =
          partial.courtCount !== undefined &&
          Number.isFinite(partial.courtCount)
            ? ALL_COURT_IDS.slice(
                0,
                clampInt(partial.courtCount, 1, ALL_COURT_IDS.length),
              )
            : state.config.courtIds;
        const courtsChanged = !arraysEqual(nextCourts, state.config.courtIds);

        const requestedTargetRounds =
          partial.targetRounds !== undefined &&
          Number.isFinite(partial.targetRounds)
            ? clampInt(
                partial.targetRounds,
                MIN_TARGET_ROUNDS,
                MAX_TARGET_ROUNDS,
              )
            : state.config.targetRounds;

        const nextTargetRounds =
          lockedRounds.length > 0
            ? Math.max(requestedTargetRounds, lockedRounds.length)
            : requestedTargetRounds;
        const targetRoundsChanged =
          nextTargetRounds !== state.config.targetRounds;

        const nextTimerSeconds =
          partial.timerSeconds !== undefined &&
          Number.isFinite(partial.timerSeconds)
            ? clampInt(partial.timerSeconds, 0, MAX_TIMER_SECONDS)
            : state.config.timerSeconds;

        const nextBalanceTiers =
          partial.balanceTiers ?? state.config.balanceTiers;
        const balanceTiersChanged =
          nextBalanceTiers !== state.config.balanceTiers;

        let nextPlayers = state.players;
        let nextPlayerSeq = Math.max(
          state.nextPlayerSeq,
          computeMinNextPlayerSeq(state.players, state.rounds),
        );
        let playersChanged = false;

        if (
          partial.playerCount !== undefined &&
          Number.isFinite(partial.playerCount)
        ) {
          // Keep counts 2-3 selectable in doubles so the UI can show insufficient-player guidance.
          const targetCount = clampInt(
            partial.playerCount,
            MIN_PLAYERS_BY_MODE.singles,
            MAX_PLAYERS,
          );

          if (targetCount < state.players.length) {
            playersChanged = true;
            const dropCount = state.players.length - targetCount;
            const referencedInRounds = collectReferencedPlayerIds(
              [],
              state.rounds,
            );
            const toDropIndices = new Set<number>();

            if (lockedRounds.length > 0) {
              for (
                let i = state.players.length - 1;
                i >= 0 && toDropIndices.size < dropCount;
                i -= 1
              ) {
                const p = state.players[i];

                if (p && !p.active && !referencedInRounds.has(p.id)) {
                  toDropIndices.add(i);
                }
              }
            }

            for (
              let i = state.players.length - 1;
              i >= 0 && toDropIndices.size < dropCount;
              i -= 1
            ) {
              const p = state.players[i];

              if (p && !p.active && !toDropIndices.has(i)) {
                toDropIndices.add(i);
              }
            }

            if (lockedRounds.length > 0) {
              for (
                let i = state.players.length - 1;
                i >= 0 && toDropIndices.size < dropCount;
                i -= 1
              ) {
                const p = state.players[i];

                if (
                  p &&
                  !referencedInRounds.has(p.id) &&
                  !toDropIndices.has(i)
                ) {
                  toDropIndices.add(i);
                }
              }
            }

            for (
              let i = state.players.length - 1;
              i >= 0 && toDropIndices.size < dropCount;
              i -= 1
            ) {
              if (!toDropIndices.has(i)) {
                toDropIndices.add(i);
              }
            }

            const retained: Player[] = [];
            const droppedActive: Player[] = [];
            const droppedInactive: Player[] = [];

            for (let i = 0; i < state.players.length; i += 1) {
              const p = state.players[i];

              if (!p) {
                continue;
              }

              if (toDropIndices.has(i)) {
                if (p.active) {
                  droppedActive.push(p);
                } else {
                  droppedInactive.push(p);
                }
              } else {
                retained.push(p);
              }
            }

            nextPlayers = retained;

            if (!hadLockedRounds && !modeChanged) {
              const newTail = [...droppedActive, ...droppedInactive];
              const currentIds = state.players.map((p) => p.id);
              const currentStash = runtime.preLockTailStash.get();
              const existingTail =
                currentStash !== null &&
                arraysEqual(currentStash.expectedPlayerIds, currentIds)
                  ? currentStash.tail
                  : [];
              runtime.preLockTailStash.set({
                expectedPlayerIds: retained.map((p) => p.id),
                tail: [...newTail, ...existingTail],
              });
            }
          } else if (targetCount > state.players.length) {
            playersChanged = true;
            const appended: Player[] = [...state.players];
            const usedIds = collectReferencedPlayerIds(appended, state.rounds);
            const usedNumbers = collectUsedPlayerNumbers(appended);
            const lateJoinOffset =
              lockedRounds.length > 0
                ? Math.min(
                    MAX_GAMES_OFFSET,
                    computeMinActiveEffectiveGames(state.players, lockedRounds),
                  )
                : 0;

            const currentIds = state.players.map((p) => p.id);
            const currentStash = runtime.preLockTailStash.get();
            const remainingStash: Player[] =
              !hadLockedRounds &&
              !modeChanged &&
              currentStash !== null &&
              arraysEqual(currentStash.expectedPlayerIds, currentIds)
                ? [...currentStash.tail]
                : [];

            while (appended.length < targetCount && remainingStash.length > 0) {
              const candidate = remainingStash.shift();

              if (
                candidate &&
                !usedIds.has(candidate.id) &&
                !usedNumbers.has(candidate.number)
              ) {
                usedIds.add(candidate.id);
                usedNumbers.add(candidate.number);
                appended.push(candidate);
              }
            }

            while (appended.length < targetCount) {
              const allocated = createUniquePlayerId(
                usedIds,
                usedNumbers,
                nextPlayerSeq,
              );
              nextPlayerSeq = allocated.nextSeq;

              if (lockedRounds.length > 0) {
                appended.push({
                  id: allocated.id,
                  number: allocated.number,
                  name: formatDefaultPlayerName(allocated.number),
                  tier: 'B',
                  active: true,
                  joinedAtRound: lockedRounds.length,
                  gamesOffset: lateJoinOffset,
                });
              } else {
                appended.push({
                  id: allocated.id,
                  number: allocated.number,
                  name: formatDefaultPlayerName(allocated.number),
                  tier: 'B',
                  active: true,
                });
              }
            }

            nextPlayers = appended;

            if (!hadLockedRounds && !modeChanged && remainingStash.length > 0) {
              runtime.preLockTailStash.set({
                expectedPlayerIds: appended.map((p) => p.id),
                tail: remainingStash,
              });
            } else {
              runtime.preLockTailStash.clear();
            }
          }
        }

        if (modeChanged) {
          nextPlayers = nextPlayers.map(stripPlayerJoinMetadata);
        }

        let nextConfig: SessionConfig = {
          mode: nextMode,
          courtIds: nextCourts,
          targetRounds: nextTargetRounds,
          timerSeconds: nextTimerSeconds,
          balanceTiers: nextBalanceTiers,
          seed: state.config.seed,
        };

        const hasRosterOrRuleChange =
          modeChanged || courtsChanged || balanceTiersChanged || playersChanged;

        let nextRounds: Round[];

        if (hasRosterOrRuleChange) {
          nextRounds = regenerateRemainingRounds(
            lockedRounds,
            nextPlayers,
            nextConfig,
          );
        } else if (targetRoundsChanged) {
          if (state.rounds.length === 0) {
            nextRounds = regenerateRemainingRounds(
              lockedRounds,
              nextPlayers,
              nextConfig,
            );
          } else if (nextTargetRounds > state.rounds.length) {
            nextRounds = regenerateRemainingRounds(
              state.rounds,
              nextPlayers,
              nextConfig,
            );
          } else if (nextTargetRounds < state.rounds.length) {
            const clampedLength = Math.max(
              lockedRounds.length,
              nextTargetRounds,
            );
            nextRounds = state.rounds.slice(0, clampedLength);
            nextConfig = {
              ...nextConfig,
              targetRounds: nextRounds.length,
            };
          } else {
            nextRounds = state.rounds;
          }
        } else {
          nextRounds = state.rounds;
        }

        const nextRoundIndex = modeChanged
          ? 0
          : clampRound(state.currentRoundIndex, nextRounds.length);

        const hasHighlighted =
          state.highlightedPlayerId !== null &&
          nextPlayers.some((p) => p.id === state.highlightedPlayerId);

        const shouldUpdateTimer =
          partial.timerSeconds !== undefined && !state.timerRunning;
        const timerSecondsChanged =
          nextTimerSeconds !== state.config.timerSeconds ||
          (shouldUpdateTimer &&
            nextTimerSeconds !== state.timerRemainingSeconds);
        const hasSetupChange =
          hasRosterOrRuleChange || targetRoundsChanged || timerSecondsChanged;

        const nextPlayedRoundIndices = modeChanged
          ? []
          : prunePlayedRoundIndices(
              state.playedRoundIndices,
              nextRounds.length,
            );

        return {
          players: nextPlayers,
          config: nextConfig,
          rounds: nextRounds,
          currentRoundIndex: nextRoundIndex,
          highlightedPlayerId: hasHighlighted
            ? state.highlightedPlayerId
            : null,
          timerRunning: modeChanged ? false : state.timerRunning,
          timerEndsAt: modeChanged ? null : state.timerEndsAt,
          timerRemainingSeconds:
            modeChanged || shouldUpdateTimer
              ? nextTimerSeconds
              : state.timerRemainingSeconds,
          nextPlayerSeq,
          playedRoundIndices: nextPlayedRoundIndices,
          previousSessionBackup: hasSetupChange
            ? null
            : state.previousSessionBackup,
        };
      });
    },

    setRound: (index) => {
      set((state) => ({
        currentRoundIndex: clampRound(index, state.rounds.length),
      }));
    },

    nextRound: () => {
      set((state) => {
        if (state.rounds.length <= 1) {
          return { currentRoundIndex: 0 };
        }

        const nextIndex = clampRound(
          state.currentRoundIndex + 1,
          state.rounds.length,
        );
        const advanced = nextIndex > state.currentRoundIndex;
        const nextPlayed = advanced
          ? addPlayedRoundIndex(
              state.playedRoundIndices,
              state.currentRoundIndex,
              state.rounds.length,
            )
          : state.playedRoundIndices;

        return {
          currentRoundIndex: nextIndex,
          playedRoundIndices: nextPlayed,
          previousSessionBackup: advanced ? null : state.previousSessionBackup,
        };
      });
    },

    prevRound: () => {
      set((state) => {
        if (state.rounds.length <= 1) {
          return { currentRoundIndex: 0 };
        }

        return {
          currentRoundIndex: clampRound(
            state.currentRoundIndex - 1,
            state.rounds.length,
          ),
        };
      });
    },

    extendRounds: (delta = 5) => {
      set((state) => {
        const safeDelta = Number.isFinite(delta)
          ? clampInt(delta, 1, MAX_TARGET_ROUNDS)
          : 5;
        const baseCount = Math.max(
          state.config.targetRounds,
          state.rounds.length,
        );
        const nextTargetRounds = Math.min(
          MAX_TARGET_ROUNDS,
          baseCount + safeDelta,
        );

        if (
          nextTargetRounds === state.config.targetRounds &&
          state.rounds.length >= nextTargetRounds
        ) {
          return state;
        }

        const nextConfig: SessionConfig = {
          ...state.config,
          targetRounds: nextTargetRounds,
        };
        const nextRounds = regenerateRemainingRounds(
          state.rounds,
          state.players,
          nextConfig,
        );

        return {
          config: nextConfig,
          rounds: nextRounds,
          currentRoundIndex: clampRound(
            state.currentRoundIndex,
            nextRounds.length,
          ),
          playedRoundIndices: prunePlayedRoundIndices(
            state.playedRoundIndices,
            nextRounds.length,
          ),
          previousSessionBackup: null,
        };
      });
    },

    reshuffle: () => {
      set((state) => {
        const lockedRounds = getLockedRounds(
          state.rounds,
          state.playedRoundIndices,
        );
        const nextConfig: SessionConfig = {
          ...state.config,
          seed: state.config.seed >= MAX_SEED ? 1 : state.config.seed + 1,
        };
        const nextRounds = regenerateRemainingRounds(
          lockedRounds,
          state.players,
          nextConfig,
        );

        return {
          config: nextConfig,
          rounds: nextRounds,
          currentRoundIndex: clampRound(
            state.currentRoundIndex,
            nextRounds.length,
          ),
          playedRoundIndices: prunePlayedRoundIndices(
            state.playedRoundIndices,
            nextRounds.length,
          ),
          previousSessionBackup: null,
        };
      });
    },
  };
}
