import {
  generateSchedule,
  MAX_PLAYERS,
  type Player,
  type SessionConfig,
} from '@/domain';
import { formatDefaultPlayerName, isDefaultPlayerName } from '../labels';
import type { SessionState } from './types';

export const SESSION_STORAGE_KEY = 'rally-draw-session';

export const DEFAULT_SESSION_CONFIG: SessionConfig = {
  mode: 'doubles',
  courtIds: ['C1', 'C2'],
  targetRounds: 10,
  timerSeconds: 600,
  balanceTiers: false,
  seed: 1,
};

export function createDefaultPlayers(count = 8): Player[] {
  const safeCount = Math.max(0, Math.min(MAX_PLAYERS, Math.floor(count)));

  return Array.from({ length: safeCount }, (_, index) => {
    const number = index + 1;

    return {
      id: `p${number}`,
      number,
      name: formatDefaultPlayerName(number),
      tier: 'B' as const,
      active: true,
    };
  });
}

export function buildDefaultSessionState(): SessionState {
  const players = createDefaultPlayers(8);
  const config: SessionConfig = {
    ...DEFAULT_SESSION_CONFIG,
    courtIds: [...DEFAULT_SESSION_CONFIG.courtIds],
  };
  const rounds = generateSchedule(players, config);

  return {
    players,
    config,
    rounds,
    currentRoundIndex: 0,
    highlightedPlayerId: null,
    timerEnabled: false,
    timerRemainingSeconds: config.timerSeconds,
    timerRunning: false,
    nextPlayerSeq: players.length + 1,
    playedRoundIndices: [],
    timerEndsAt: null,
    timerResetSeq: 0,
    previousSessionBackup: null,
  };
}

/**
 * Reports whether the current session holds active progress or roster
 * customizations that would be lost if overwritten by an import.
 *
 * Pre-play setup tweaks (player count, courts, target rounds, timer, or mode)
 * intentionally return `false` so opening a shared link in a fresh tab imports
 * directly without a confirmation prompt or undo backup.
 */
export function hasActiveSessionData(
  state: Pick<
    SessionState,
    'rounds' | 'currentRoundIndex' | 'playedRoundIndices' | 'players'
  >,
): boolean {
  if (state.currentRoundIndex > 0) {
    return true;
  }

  if (state.playedRoundIndices.length > 0) {
    return true;
  }

  if (
    state.rounds.some((round) =>
      round.matches.some((match) => match.score !== undefined),
    )
  ) {
    return true;
  }

  return state.players.some(
    (player) =>
      !isDefaultPlayerName(player.name, player.number) ||
      (player.tier ?? 'B') !== 'B' ||
      !player.active,
  );
}
