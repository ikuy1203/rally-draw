import {
  clampRound,
  generateSchedule,
  type Player,
  type Round,
  type SessionConfig,
  type SkillTier,
} from '@/domain';
import { clampInt, stripPlayerJoinMetadata } from '../playerValidation';
import {
  decodeSessionShare,
  encodeSessionShare,
  type SharedSessionSnapshot,
} from '../urlCodec';
import { buildDefaultSessionState, hasActiveSessionData } from './defaults';
import { computeMinNextPlayerSeq } from './playerSequence';
import { roundsMatchConfig } from './roundLocks';
import type { SessionStoreRuntime } from './runtime';
import type {
  SessionActions,
  SessionBackupSnapshot,
  SessionGet,
  SessionSet,
} from './types';

// Groups whole-session snapshot replacement actions (share import, undo backup
// restore, and full session reset) that share default-state and stash reset rules.
type ShareActionSlice = Pick<
  SessionActions,
  | 'importSharedSession'
  | 'restorePreviousSession'
  | 'clearSessionBackup'
  | 'resetSession'
>;

export function createShareActions(
  set: SessionSet,
  get: SessionGet,
  runtime: SessionStoreRuntime,
): ShareActionSlice {
  return {
    importSharedSession: (encodedOrSnapshot) => {
      let snapshot: SharedSessionSnapshot | null;

      if (typeof encodedOrSnapshot === 'string') {
        snapshot = decodeSessionShare(encodedOrSnapshot);
      } else {
        try {
          snapshot = decodeSessionShare(encodeSessionShare(encodedOrSnapshot));
        } catch {
          snapshot = null;
        }
      }

      if (!snapshot) {
        return false;
      }

      runtime.preLockTailStash.clear();

      const currentState = get();
      const backup: SessionBackupSnapshot | null = hasActiveSessionData(
        currentState,
      )
        ? {
            players: currentState.players,
            config: currentState.config,
            rounds: currentState.rounds,
            currentRoundIndex: currentState.currentRoundIndex,
            highlightedPlayerId: currentState.highlightedPlayerId,
            timerEnabled: currentState.timerEnabled,
            timerRemainingSeconds: currentState.timerRemainingSeconds,
            nextPlayerSeq: currentState.nextPlayerSeq,
            playedRoundIndices: currentState.playedRoundIndices,
          }
        : null;

      const config: SessionConfig = {
        mode: snapshot.config.mode,
        courtIds: [...snapshot.config.courtIds],
        targetRounds: snapshot.config.targetRounds,
        timerSeconds: snapshot.config.timerSeconds,
        balanceTiers: snapshot.config.balanceTiers,
        seed: snapshot.config.seed,
      };

      let players: Player[] = snapshot.players.map((p) => {
        const player: {
          id: string;
          number: number;
          name: string;
          tier?: SkillTier;
          active: boolean;
          joinedAtRound?: number;
          gamesOffset?: number;
        } = {
          id: p.id,
          number: p.number,
          name: p.name,
          active: p.active,
        };

        if (p.tier !== undefined) {
          player.tier = p.tier;
        }

        if (p.joinedAtRound !== undefined) {
          player.joinedAtRound = clampInt(
            p.joinedAtRound,
            0,
            config.targetRounds,
          );
        }

        if (p.gamesOffset !== undefined) {
          player.gamesOffset = p.gamesOffset;
        }

        return player;
      });

      const providedRounds = snapshot.rounds;
      const validProvidedRounds =
        providedRounds !== undefined &&
        providedRounds.length > 0 &&
        roundsMatchConfig(providedRounds, players, config)
          ? providedRounds
          : null;
      const usedProvidedRounds = validProvidedRounds !== null;
      const hadExplicitRounds =
        typeof encodedOrSnapshot === 'string'
          ? providedRounds !== undefined
          : encodedOrSnapshot.rounds !== undefined;
      const rejectedProvidedRounds = hadExplicitRounds && !usedProvidedRounds;

      if (!usedProvidedRounds) {
        players = players.map(stripPlayerJoinMetadata);
      }

      const baseRounds: readonly Round[] =
        validProvidedRounds ?? generateSchedule(players, config);
      const importedAt = Date.now();
      const sharedScores = rejectedProvidedRounds ? undefined : snapshot.scores;

      const rounds: Round[] = baseRounds.map((round) => ({
        roundIndex: round.roundIndex,
        matches: round.matches.map((match) => {
          const scoreEntry =
            sharedScores !== undefined &&
            Object.prototype.hasOwnProperty.call(sharedScores, match.matchId)
              ? sharedScores[match.matchId]
              : undefined;

          if (!scoreEntry) {
            return {
              matchId: match.matchId,
              courtId: match.courtId,
              teamA: match.teamA,
              teamB: match.teamB,
            };
          }

          return {
            matchId: match.matchId,
            courtId: match.courtId,
            teamA: match.teamA,
            teamB: match.teamB,
            score: {
              teamAScore: scoreEntry.a,
              teamBScore: scoreEntry.b,
              updatedAt: importedAt,
            },
          };
        }),
        restingPlayerIds: [...round.restingPlayerIds],
      }));

      const clampedCurrentRoundIndex = rejectedProvidedRounds
        ? 0
        : clampRound(snapshot.currentRoundIndex, rounds.length);

      let lastScoredIndex = -1;

      for (let i = 0; i < rounds.length; i += 1) {
        if (rounds[i]?.matches.some((match) => match.score !== undefined)) {
          lastScoredIndex = i;
        }
      }

      let maxJoinedAtRound = 0;

      if (usedProvidedRounds) {
        for (const player of players) {
          if (
            player.joinedAtRound !== undefined &&
            player.joinedAtRound <= rounds.length &&
            player.joinedAtRound > maxJoinedAtRound
          ) {
            maxJoinedAtRound = player.joinedAtRound;
          }
        }
      }

      const lastPlayedIndex =
        rounds.length > 0
          ? Math.min(
              rounds.length - 1,
              Math.max(
                lastScoredIndex,
                clampedCurrentRoundIndex - 1,
                maxJoinedAtRound - 1,
              ),
            )
          : -1;
      const playedRoundIndices: number[] =
        lastPlayedIndex >= 0
          ? Array.from({ length: lastPlayedIndex + 1 }, (_, idx) => idx)
          : [];

      const nextPlayerSeq = computeMinNextPlayerSeq(players, rounds);

      // Preserve the recipient device's `timerEnabled` UI preference; shared
      // snapshots carry `config.timerSeconds` but omit device-local visibility.
      set({
        players,
        config,
        rounds,
        currentRoundIndex: clampedCurrentRoundIndex,
        highlightedPlayerId: null,
        timerRemainingSeconds: config.timerSeconds,
        timerRunning: false,
        timerEndsAt: null,
        nextPlayerSeq,
        playedRoundIndices,
        previousSessionBackup: backup,
      });

      return true;
    },

    restorePreviousSession: () => {
      const backup = get().previousSessionBackup;

      if (!backup) {
        return false;
      }

      runtime.preLockTailStash.clear();

      set({
        players: backup.players,
        config: backup.config,
        rounds: backup.rounds,
        currentRoundIndex: backup.currentRoundIndex,
        highlightedPlayerId: backup.highlightedPlayerId,
        timerEnabled: backup.timerEnabled,
        timerRemainingSeconds: backup.timerRemainingSeconds,
        nextPlayerSeq: backup.nextPlayerSeq,
        playedRoundIndices: backup.playedRoundIndices,
        timerRunning: false,
        timerEndsAt: null,
        previousSessionBackup: null,
      });

      return true;
    },

    clearSessionBackup: () => {
      if (get().previousSessionBackup === null) {
        return;
      }

      set({ previousSessionBackup: null });
    },

    resetSession: () => {
      runtime.preLockTailStash.clear();

      set(buildDefaultSessionState());
    },
  };
}
