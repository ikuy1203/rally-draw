import { MAX_SCORE_VALUE } from '@/domain';
import { MAX_GAMES_OFFSET, stripPlayerJoinMetadata } from '../playerValidation';
import {
  addPlayedRoundIndex,
  computeMinActiveEffectiveGames,
  countScheduledGamesForPlayer,
  getLockedRounds,
} from './roundLocks';
import type { SessionStoreRuntime } from './runtime';
import type { SessionActions, SessionSet } from './types';

type ScoreActionSlice = Pick<
  SessionActions,
  'recordMatchScore' | 'clearMatchScore'
>;

export function createScoreActions(
  set: SessionSet,
  runtime: SessionStoreRuntime,
): ScoreActionSlice {
  return {
    recordMatchScore: (roundIndex, matchId, teamAScore, teamBScore) => {
      if (
        !Number.isInteger(roundIndex) ||
        !Number.isInteger(teamAScore) ||
        !Number.isInteger(teamBScore) ||
        teamAScore < 0 ||
        teamBScore < 0 ||
        teamAScore > MAX_SCORE_VALUE ||
        teamBScore > MAX_SCORE_VALUE
      ) {
        return;
      }

      set((state) => {
        const targetRound = state.rounds[roundIndex];

        if (!targetRound) {
          return state;
        }

        let matchFound = false;
        const updatedAt = Date.now();
        const nextRounds = state.rounds.map((round, index) => {
          if (index !== roundIndex) {
            return round;
          }

          const nextMatches = round.matches.map((match) => {
            if (match.matchId !== matchId) {
              return match;
            }

            matchFound = true;

            return {
              ...match,
              score: {
                teamAScore,
                teamBScore,
                updatedAt,
              },
            };
          });

          return {
            ...round,
            matches: nextMatches,
          };
        });

        if (!matchFound) {
          return state;
        }

        runtime.preLockTailStash.clear();

        return {
          rounds: nextRounds,
          playedRoundIndices: addPlayedRoundIndex(
            state.playedRoundIndices,
            roundIndex,
            nextRounds.length,
          ),
          previousSessionBackup: null,
        };
      });
    },

    clearMatchScore: (roundIndex, matchId) => {
      if (!Number.isInteger(roundIndex) || roundIndex < 0) {
        return;
      }

      set((state) => {
        const targetRound = state.rounds[roundIndex];

        if (!targetRound) {
          return state;
        }

        let matchFound = false;
        let hadScore = false;
        const nextRounds = state.rounds.map((round, index) => {
          if (index !== roundIndex) {
            return round;
          }

          const nextMatches = round.matches.map((match) => {
            if (match.matchId !== matchId) {
              return match;
            }

            matchFound = true;

            if (match.score !== undefined) {
              hadScore = true;
            }

            return {
              matchId: match.matchId,
              courtId: match.courtId,
              teamA: match.teamA,
              teamB: match.teamB,
            };
          });

          return {
            ...round,
            matches: nextMatches,
          };
        });

        if (!matchFound) {
          return state;
        }

        const nextTargetRound = nextRounds[roundIndex];
        const prevRound =
          roundIndex > 0 ? nextRounds[roundIndex - 1] : undefined;
        const isJumpedUnplayedTab =
          roundIndex === state.currentRoundIndex &&
          roundIndex > 0 &&
          !state.timerRunning &&
          !state.playedRoundIndices.includes(roundIndex - 1) &&
          (prevRound === undefined ||
            prevRound.matches.every((match) => match.score === undefined));
        const shouldUnlockFutureRound =
          (roundIndex > state.currentRoundIndex || isJumpedUnplayedTab) &&
          nextTargetRound !== undefined &&
          nextTargetRound.matches.every((match) => match.score === undefined);
        const nextPlayedRoundIndices = shouldUnlockFutureRound
          ? state.playedRoundIndices.filter((idx) => idx !== roundIndex)
          : state.playedRoundIndices;

        if (
          !hadScore &&
          nextPlayedRoundIndices.length === state.playedRoundIndices.length
        ) {
          return state;
        }

        const prevLockedCount = getLockedRounds(
          state.rounds,
          state.playedRoundIndices,
        ).length;
        const nextLockedRounds = getLockedRounds(
          nextRounds,
          nextPlayedRoundIndices,
        );
        const nextLockedCount = nextLockedRounds.length;
        let nextPlayers = state.players;

        if (shouldUnlockFutureRound && nextLockedCount < prevLockedCount) {
          if (nextLockedCount === 0) {
            const hasJoinOrOffsetMetadata = state.players.some(
              (player) =>
                player.joinedAtRound !== undefined ||
                player.gamesOffset !== undefined,
            );

            if (hasJoinOrOffsetMetadata) {
              nextPlayers = state.players.map(stripPlayerJoinMetadata);
            }
          } else if (
            state.players.some(
              (player) => (player.joinedAtRound ?? 0) > nextLockedCount,
            )
          ) {
            const baselinePlayers = state.players.filter(
              (player) => (player.joinedAtRound ?? 0) <= nextLockedCount,
            );
            const minActiveEffective = computeMinActiveEffectiveGames(
              baselinePlayers,
              nextLockedRounds,
            );

            nextPlayers = state.players.map((player) => {
              if ((player.joinedAtRound ?? 0) <= nextLockedCount) {
                return player;
              }

              const scheduledInLocked = countScheduledGamesForPlayer(
                player.id,
                nextLockedRounds,
              );
              const recomputedOffset = Math.min(
                MAX_GAMES_OFFSET,
                Math.max(0, minActiveEffective - scheduledInLocked),
              );

              if (recomputedOffset === 0) {
                return stripPlayerJoinMetadata(player);
              }

              return {
                ...player,
                joinedAtRound: nextLockedCount,
                gamesOffset: recomputedOffset,
              };
            });
          }
        }

        return {
          players: nextPlayers,
          rounds: nextRounds,
          playedRoundIndices: nextPlayedRoundIndices,
          previousSessionBackup: null,
        };
      });
    },
  };
}
