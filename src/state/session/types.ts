import type { StoreApi } from 'zustand';
import type {
  MatchMode,
  Player,
  Round,
  SessionConfig,
  SkillTier,
} from '@/domain';
import type { SharedSessionSnapshot } from '../urlCodec';

export interface SetupPatch {
  readonly playerCount?: number;
  readonly mode?: MatchMode;
  readonly courtCount?: number;
  readonly targetRounds?: number;
  readonly timerSeconds?: number;
  readonly balanceTiers?: boolean;
}

export interface SessionBackupSnapshot {
  readonly players: Player[];
  readonly config: SessionConfig;
  readonly rounds: Round[];
  readonly currentRoundIndex: number;
  readonly highlightedPlayerId: string | null;
  readonly timerEnabled: boolean;
  readonly timerRemainingSeconds: number;
  readonly nextPlayerSeq: number;
  readonly playedRoundIndices: number[];
}

export interface SessionState {
  readonly players: Player[];
  readonly config: SessionConfig;
  readonly rounds: Round[];
  readonly currentRoundIndex: number;
  readonly highlightedPlayerId: string | null;
  readonly timerEnabled: boolean;
  readonly timerRemainingSeconds: number;
  readonly timerRunning: boolean;
  readonly nextPlayerSeq: number;
  readonly playedRoundIndices: number[];
  readonly timerEndsAt: number | null;
  readonly timerResetSeq: number;
  readonly previousSessionBackup: SessionBackupSnapshot | null;
}

export interface SessionActions {
  readonly updateSetup: (partial: SetupPatch) => void;
  readonly setRound: (index: number) => void;
  readonly nextRound: () => void;
  readonly prevRound: () => void;
  readonly extendRounds: (delta?: number) => void;
  readonly reshuffle: () => void;
  readonly addPlayer: (name: string, tier?: SkillTier) => void;
  readonly updatePlayer: (
    playerId: string,
    patch: { readonly name?: string; readonly tier?: SkillTier },
  ) => void;
  readonly removePlayer: (playerId: string) => void;
  readonly togglePlayerActive: (playerId: string) => void;
  readonly resetPlayerNames: () => void;
  readonly recordMatchScore: (
    roundIndex: number,
    matchId: string,
    teamAScore: number,
    teamBScore: number,
  ) => void;
  readonly clearMatchScore: (roundIndex: number, matchId: string) => void;

  /**
   * Advances the active countdown without writing to storage on intermediate
   * ticks; only reaching zero persists. Call `syncTimerToStorage` on page hide
   * to flush elapsed time.
   */
  readonly tickTimer: (nowMs?: number) => void;
  readonly startTimer: () => void;
  readonly pauseTimer: () => void;
  readonly resetTimer: (seconds?: number) => void;
  readonly setTimerEnabled: (enabled: boolean) => void;

  /**
   * Reconciles remaining time from `timerEndsAt` and flushes it to storage,
   * keeping active timers running unless remaining time reaches zero; required
   * on page hide while ticks suppress persistence.
   */
  readonly syncTimerToStorage: () => void;
  readonly importSharedSession: (
    encodedOrSnapshot: string | SharedSessionSnapshot,
  ) => boolean;
  readonly restorePreviousSession: () => boolean;
  readonly clearSessionBackup: () => void;
  readonly resetSession: () => void;
  readonly setHighlightedPlayer: (id: string | null) => void;
}

export type SessionStore = SessionState & SessionActions;

export type PersistedSessionState = Pick<
  SessionState,
  | 'players'
  | 'config'
  | 'rounds'
  | 'currentRoundIndex'
  | 'highlightedPlayerId'
  | 'timerEnabled'
  | 'timerRemainingSeconds'
  | 'nextPlayerSeq'
  | 'playedRoundIndices'
>;

export type SessionSet = StoreApi<SessionStore>['setState'];
export type SessionGet = StoreApi<SessionStore>['getState'];
