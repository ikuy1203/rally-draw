import { clampInt, MAX_TIMER_SECONDS } from '../playerValidation';
import { addPlayedRoundIndex } from './roundLocks';
import type { SessionStoreRuntime } from './runtime';
import type { SessionActions, SessionGet, SessionSet } from './types';

type TimerActionSlice = Pick<
  SessionActions,
  | 'tickTimer'
  | 'startTimer'
  | 'pauseTimer'
  | 'resetTimer'
  | 'setTimerEnabled'
  | 'syncTimerToStorage'
>;

export function createTimerActions(
  set: SessionSet,
  get: SessionGet,
  runtime: SessionStoreRuntime,
): TimerActionSlice {
  return {
    tickTimer: (nowMs) => {
      const current = get();

      if (!current.timerRunning) {
        return;
      }

      const nextRemaining =
        nowMs !== undefined && current.timerEndsAt !== null
          ? Math.max(0, Math.ceil((current.timerEndsAt - nowMs) / 1000))
          : Math.max(0, current.timerRemainingSeconds - 1);
      const stillRunning = nextRemaining > 0;
      const nextEndsAt = !stillRunning
        ? null
        : nowMs !== undefined
          ? current.timerEndsAt
          : current.timerEndsAt !== null
            ? current.timerEndsAt - 1000
            : null;

      runtime.persistWriteGate.runWithSuppression(stillRunning, () => {
        set({
          timerRemainingSeconds: nextRemaining,
          timerRunning: stillRunning,
          timerEndsAt: nextEndsAt,
        });
      });
    },

    startTimer: () => {
      set((state) => {
        if (state.timerRemainingSeconds <= 0) {
          return {
            timerRunning: false,
            timerEndsAt: null,
          };
        }

        return {
          timerRunning: true,
          timerEndsAt: Date.now() + state.timerRemainingSeconds * 1000,
          playedRoundIndices: addPlayedRoundIndex(
            state.playedRoundIndices,
            state.currentRoundIndex,
            state.rounds.length,
          ),
          previousSessionBackup: null,
        };
      });
    },

    pauseTimer: () => {
      if (!get().timerRunning) {
        return;
      }

      set((state) => {
        if (!state.timerRunning) {
          return state;
        }

        const nextRemaining =
          state.timerEndsAt !== null
            ? Math.max(0, Math.ceil((state.timerEndsAt - Date.now()) / 1000))
            : state.timerRemainingSeconds;

        return {
          timerRunning: false,
          timerEndsAt: null,
          timerRemainingSeconds: nextRemaining,
        };
      });
    },

    resetTimer: (seconds) => {
      set((state) => {
        const targetSeconds =
          seconds !== undefined && Number.isFinite(seconds)
            ? clampInt(seconds, 0, MAX_TIMER_SECONDS)
            : state.config.timerSeconds;

        return {
          timerRemainingSeconds: targetSeconds,
          timerRunning: false,
          timerEndsAt: null,
          timerResetSeq: state.timerResetSeq + 1,
        };
      });
    },

    setTimerEnabled: (enabled) => {
      set((state) => {
        if (enabled) {
          if (state.timerEnabled) {
            return state;
          }

          return { timerEnabled: true };
        }

        if (!state.timerEnabled && !state.timerRunning) {
          return state;
        }

        const nextRemaining =
          state.timerRunning && state.timerEndsAt !== null
            ? Math.max(0, Math.ceil((state.timerEndsAt - Date.now()) / 1000))
            : state.timerRemainingSeconds;

        return {
          timerEnabled: false,
          timerRunning: false,
          timerEndsAt: null,
          timerRemainingSeconds: nextRemaining,
        };
      });
    },

    syncTimerToStorage: () => {
      const state = get();
      const nextRemaining =
        state.timerRunning && state.timerEndsAt !== null
          ? Math.max(0, Math.ceil((state.timerEndsAt - Date.now()) / 1000))
          : state.timerRemainingSeconds;
      const stillRunning = state.timerRunning && nextRemaining > 0;

      set({
        timerRemainingSeconds: nextRemaining,
        timerRunning: stillRunning,
        timerEndsAt: stillRunning ? state.timerEndsAt : null,
      });
    },
  };
}
