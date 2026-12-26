import {
  clampRound,
  MAX_PLAYERS,
  type Player,
  regenerateRemainingRounds,
  type SkillTier,
} from '@/domain';
import { formatDefaultPlayerName, isDefaultPlayerName } from '../labels';
import {
  isSkillTier,
  MAX_GAMES_OFFSET,
  stripUnsafeNameChars,
  truncatePlayerName,
} from '../playerValidation';
import {
  collectReferencedPlayerIds,
  collectUsedPlayerNumbers,
  computeMinNextPlayerSeq,
  createUniquePlayerId,
} from './playerSequence';
import {
  computeMinActiveEffectiveGames,
  countScheduledGamesForPlayer,
  getLockedRounds,
  prunePlayedRoundIndices,
} from './roundLocks';
import type { SessionStoreRuntime } from './runtime';
import type { SessionActions, SessionSet } from './types';

type RosterActionSlice = Pick<
  SessionActions,
  | 'addPlayer'
  | 'updatePlayer'
  | 'removePlayer'
  | 'togglePlayerActive'
  | 'resetPlayerNames'
  | 'setHighlightedPlayer'
>;

export function createRosterActions(
  set: SessionSet,
  runtime: SessionStoreRuntime,
): RosterActionSlice {
  return {
    addPlayer: (name, tier = 'B') => {
      runtime.preLockTailStash.clear();

      set((state) => {
        if (state.players.length >= MAX_PLAYERS) {
          return state;
        }

        const lockedRounds = getLockedRounds(
          state.rounds,
          state.playedRoundIndices,
        );
        const gamesOffset = Math.min(
          MAX_GAMES_OFFSET,
          computeMinActiveEffectiveGames(state.players, lockedRounds),
        );
        const usedIds = collectReferencedPlayerIds(state.players, state.rounds);
        const usedNumbers = collectUsedPlayerNumbers(state.players);
        const effectiveSeq = Math.max(
          state.nextPlayerSeq,
          computeMinNextPlayerSeq(state.players, state.rounds),
        );
        const allocated = createUniquePlayerId(
          usedIds,
          usedNumbers,
          effectiveSeq,
        );
        const trimmedName = truncatePlayerName(
          stripUnsafeNameChars(name).trim(),
        );
        const validTier: SkillTier = isSkillTier(tier) ? tier : 'B';

        const newPlayer: Player = {
          id: allocated.id,
          number: allocated.number,
          name:
            trimmedName.length > 0
              ? trimmedName
              : formatDefaultPlayerName(allocated.number),
          tier: validTier,
          active: true,
          joinedAtRound: lockedRounds.length,
          gamesOffset,
        };

        const nextPlayers = [...state.players, newPlayer];
        const nextRounds = regenerateRemainingRounds(
          lockedRounds,
          nextPlayers,
          state.config,
        );

        return {
          players: nextPlayers,
          rounds: nextRounds,
          currentRoundIndex: clampRound(
            state.currentRoundIndex,
            nextRounds.length,
          ),
          nextPlayerSeq: allocated.nextSeq,
          playedRoundIndices: prunePlayedRoundIndices(
            state.playedRoundIndices,
            nextRounds.length,
          ),
          previousSessionBackup: null,
        };
      });
    },

    updatePlayer: (playerId, patch) => {
      set((state) => {
        let found = false;
        let nameChanged = false;
        let tierChanged = false;

        const nextPlayers = state.players.map((player) => {
          if (player.id !== playerId) {
            return player;
          }

          found = true;
          const nextName =
            patch.name !== undefined
              ? truncatePlayerName(stripUnsafeNameChars(patch.name).trim()) ||
                player.name
              : player.name;
          const nextTier =
            patch.tier !== undefined && isSkillTier(patch.tier)
              ? patch.tier
              : player.tier;

          if (nextName !== player.name) {
            nameChanged = true;
          }

          if (nextTier !== player.tier) {
            tierChanged = true;
          }

          if (nextName === player.name && nextTier === player.tier) {
            return player;
          }

          const updated: {
            id: string;
            number: number;
            name: string;
            tier?: SkillTier;
            active: boolean;
            joinedAtRound?: number;
            gamesOffset?: number;
          } = {
            id: player.id,
            number: player.number,
            name: nextName,
            active: player.active,
          };

          if (nextTier !== undefined) {
            updated.tier = nextTier;
          }

          if (player.joinedAtRound !== undefined) {
            updated.joinedAtRound = player.joinedAtRound;
          }

          if (player.gamesOffset !== undefined) {
            updated.gamesOffset = player.gamesOffset;
          }

          return updated;
        });

        if (!found || (!nameChanged && !tierChanged)) {
          return state;
        }

        runtime.preLockTailStash.clear();

        if (tierChanged && state.config.balanceTiers) {
          const lockedRounds = getLockedRounds(
            state.rounds,
            state.playedRoundIndices,
          );
          const nextRounds = regenerateRemainingRounds(
            lockedRounds,
            nextPlayers,
            state.config,
          );

          return {
            players: nextPlayers,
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
        }

        return {
          players: nextPlayers,
          previousSessionBackup: null,
        };
      });
    },

    removePlayer: (playerId) => {
      runtime.preLockTailStash.clear();

      set((state) => {
        if (!state.players.some((p) => p.id === playerId)) {
          return state;
        }

        const nextPlayers = state.players.filter((p) => p.id !== playerId);
        const lockedRounds = getLockedRounds(
          state.rounds,
          state.playedRoundIndices,
        );
        const nextRounds = regenerateRemainingRounds(
          lockedRounds,
          nextPlayers,
          state.config,
        );

        return {
          players: nextPlayers,
          rounds: nextRounds,
          currentRoundIndex: clampRound(
            state.currentRoundIndex,
            nextRounds.length,
          ),
          highlightedPlayerId:
            state.highlightedPlayerId === playerId
              ? null
              : state.highlightedPlayerId,
          playedRoundIndices: prunePlayedRoundIndices(
            state.playedRoundIndices,
            nextRounds.length,
          ),
          previousSessionBackup: null,
        };
      });
    },

    togglePlayerActive: (playerId) => {
      runtime.preLockTailStash.clear();

      set((state) => {
        const targetPlayer = state.players.find((p) => p.id === playerId);

        if (!targetPlayer) {
          return state;
        }

        const lockedRounds = getLockedRounds(
          state.rounds,
          state.playedRoundIndices,
        );
        const nextActive = !targetPlayer.active;
        let nextGamesOffset = targetPlayer.gamesOffset;
        let nextJoinedAtRound = targetPlayer.joinedAtRound;

        if (nextActive && lockedRounds.length > 0) {
          const otherActive = state.players.filter(
            (p) => p.id !== playerId && p.active,
          );

          if (otherActive.length > 0) {
            const minActiveEffective = computeMinActiveEffectiveGames(
              otherActive,
              lockedRounds,
            );
            const scheduledInLocked = countScheduledGamesForPlayer(
              playerId,
              lockedRounds,
            );

            if (
              scheduledInLocked + (nextGamesOffset ?? 0) <
              minActiveEffective
            ) {
              nextGamesOffset = Math.min(
                MAX_GAMES_OFFSET,
                minActiveEffective - scheduledInLocked,
              );
              // Anchor the catch-up offset to lockedRounds.length so future-round
              // unlocks in clearMatchScore and rewound share imports handle it consistently.
              nextJoinedAtRound = lockedRounds.length;
            }
          }
        }

        const nextPlayers = state.players.map((player) => {
          if (player.id !== playerId) {
            return player;
          }

          const updated: {
            id: string;
            number: number;
            name: string;
            tier?: SkillTier;
            active: boolean;
            joinedAtRound?: number;
            gamesOffset?: number;
          } = {
            id: player.id,
            number: player.number,
            name: player.name,
            active: nextActive,
          };

          if (player.tier !== undefined) {
            updated.tier = player.tier;
          }

          if (nextJoinedAtRound !== undefined) {
            updated.joinedAtRound = nextJoinedAtRound;
          }

          if (nextGamesOffset !== undefined) {
            updated.gamesOffset = nextGamesOffset;
          }

          return updated;
        });

        const nextRounds = regenerateRemainingRounds(
          lockedRounds,
          nextPlayers,
          state.config,
        );

        return {
          players: nextPlayers,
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

    resetPlayerNames: () => {
      set((state) => {
        if (
          state.players.every((player) =>
            isDefaultPlayerName(player.name, player.number),
          )
        ) {
          return state;
        }

        runtime.preLockTailStash.clear();

        return {
          players: state.players.map((player) => ({
            ...player,
            name: formatDefaultPlayerName(player.number),
          })),
          previousSessionBackup: null,
        };
      });
    },

    setHighlightedPlayer: (highlightedPlayerId) => {
      set({ highlightedPlayerId });
    },
  };
}
