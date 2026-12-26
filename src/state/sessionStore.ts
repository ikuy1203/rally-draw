import { create } from 'zustand';
import { persist } from 'zustand/middleware';
import {
  buildDefaultSessionState,
  createDefaultPlayers,
  DEFAULT_SESSION_CONFIG,
  hasActiveSessionData,
  SESSION_STORAGE_KEY,
} from './session/defaults';
import {
  createSafePersistStorage,
  sanitizePersistedState,
  toPersistedState,
} from './session/persistence';
import { createRosterActions } from './session/rosterActions';
import { getLockedRoundsCount } from './session/roundLocks';
import {
  createSessionStoreRuntime,
  type SessionStoreRuntime,
} from './session/runtime';
import { createScoreActions } from './session/scoreActions';
import { createSetupActions } from './session/setupActions';
import { createShareActions } from './session/shareActions';
import { createTimerActions } from './session/timerActions';
import type {
  PersistedSessionState,
  SessionActions,
  SessionBackupSnapshot,
  SessionState,
  SessionStore,
  SetupPatch,
} from './session/types';

export { MAX_TARGET_ROUNDS } from './playerValidation';
export {
  createDefaultPlayers,
  DEFAULT_SESSION_CONFIG,
  getLockedRoundsCount,
  hasActiveSessionData,
  SESSION_STORAGE_KEY,
  type SessionActions,
  type SessionBackupSnapshot,
  type SessionState,
  type SessionStore,
  type SetupPatch,
};

const defaultRuntime = createSessionStoreRuntime();

export function createInitialSessionState(): SessionState {
  defaultRuntime.preLockTailStash.clear();

  return buildDefaultSessionState();
}

function createSessionStore(runtime: SessionStoreRuntime) {
  runtime.preLockTailStash.clear();

  return create<SessionStore>()(
    persist(
      (set, get) => ({
        ...buildDefaultSessionState(),
        ...createSetupActions(set, runtime),
        ...createRosterActions(set, runtime),
        ...createScoreActions(set, runtime),
        ...createTimerActions(set, get, runtime),
        ...createShareActions(set, get, runtime),
      }),
      {
        name: SESSION_STORAGE_KEY,
        version: 0,
        storage: createSafePersistStorage(runtime.persistWriteGate),
        partialize: (state): PersistedSessionState => toPersistedState(state),
        merge: (persistedState, currentState) => ({
          ...currentState,
          ...sanitizePersistedState(persistedState),
          timerRunning: false,
          timerEndsAt: null,
          timerResetSeq: 0,
          previousSessionBackup: null,
        }),
      },
    ),
  );
}

export const useSessionStore = createSessionStore(defaultRuntime);
