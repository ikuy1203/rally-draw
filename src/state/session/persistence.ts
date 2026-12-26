import {
  createJSONStorage,
  type PersistStorage,
  type StateStorage,
} from 'zustand/middleware';
import {
  ALL_COURT_IDS,
  clampRound,
  type CourtId,
  type CourtMatch,
  generateSchedule,
  type MatchScore,
  MAX_PLAYERS,
  MAX_SCORE_VALUE,
  type Player,
  type Round,
  type SessionConfig,
  type SkillTier,
} from '@/domain';
import {
  clampInt,
  isCourtId,
  isFiniteNumber,
  isMatchMode,
  isRecord,
  isSkillTier,
  isValidPlayerIdString,
  MAX_GAMES_OFFSET,
  MAX_PLAYER_NUMBER,
  MAX_SEED,
  MAX_TARGET_ROUNDS,
  MAX_TIMER_SECONDS,
  MIN_TARGET_ROUNDS,
  stripPlayerJoinMetadata,
  stripUnsafeNameChars,
  truncatePlayerName,
} from '../playerValidation';
import { buildDefaultSessionState } from './defaults';
import { computeMinNextPlayerSeq } from './playerSequence';
import { prunePlayedRoundIndices, roundsMatchConfig } from './roundLocks';
import type { PersistWriteGate } from './runtime';
import type { PersistedSessionState, SessionState } from './types';

function sanitizePlayer(raw: unknown, maxJoinedAtRound: number): Player | null {
  if (!isRecord(raw)) {
    return null;
  }

  const id = raw['id'];
  const number = raw['number'];
  const name = raw['name'];
  const tier = raw['tier'];
  const active = raw['active'];
  const joinedAtRound = raw['joinedAtRound'];
  const gamesOffset = raw['gamesOffset'];

  if (
    !isValidPlayerIdString(id) ||
    !isFiniteNumber(number) ||
    typeof name !== 'string' ||
    typeof active !== 'boolean'
  ) {
    return null;
  }

  if (tier !== undefined && !isSkillTier(tier)) {
    return null;
  }

  const trimmedName = truncatePlayerName(stripUnsafeNameChars(name).trim());

  if (trimmedName.length === 0) {
    return null;
  }

  const player: {
    id: string;
    number: number;
    name: string;
    tier?: SkillTier;
    active: boolean;
    joinedAtRound?: number;
    gamesOffset?: number;
  } = {
    id,
    number: clampInt(number, 1, MAX_PLAYER_NUMBER),
    name: trimmedName,
    active,
  };

  if (tier !== undefined) {
    player.tier = tier;
  }

  if (isFiniteNumber(joinedAtRound)) {
    player.joinedAtRound = clampInt(joinedAtRound, 0, maxJoinedAtRound);
  }

  if (isFiniteNumber(gamesOffset)) {
    player.gamesOffset = clampInt(gamesOffset, 0, MAX_GAMES_OFFSET);
  }

  return player;
}

function sanitizeConfig(raw: unknown): SessionConfig | null {
  if (!isRecord(raw)) {
    return null;
  }

  const mode = raw['mode'];
  const courtIdsRaw = raw['courtIds'];
  const targetRounds = raw['targetRounds'];
  const timerSeconds = raw['timerSeconds'];
  const balanceTiers = raw['balanceTiers'];
  const seed = raw['seed'];

  if (
    !isMatchMode(mode) ||
    !Array.isArray(courtIdsRaw) ||
    !isFiniteNumber(targetRounds) ||
    !isFiniteNumber(timerSeconds) ||
    typeof balanceTiers !== 'boolean' ||
    !isFiniteNumber(seed)
  ) {
    return null;
  }

  if (courtIdsRaw.length === 0 || courtIdsRaw.length > ALL_COURT_IDS.length) {
    return null;
  }

  for (let idx = 0; idx < courtIdsRaw.length; idx += 1) {
    if (courtIdsRaw[idx] !== ALL_COURT_IDS[idx]) {
      return null;
    }
  }

  return {
    mode,
    courtIds: ALL_COURT_IDS.slice(0, courtIdsRaw.length),
    targetRounds: clampInt(targetRounds, MIN_TARGET_ROUNDS, MAX_TARGET_ROUNDS),
    timerSeconds: clampInt(timerSeconds, 0, MAX_TIMER_SECONDS),
    balanceTiers,
    seed: clampInt(seed, 0, MAX_SEED),
  };
}

function sanitizeTeamIds(
  raw: unknown,
): readonly [string] | readonly [string, string] | null {
  if (!isRecord(raw) || !Array.isArray(raw['playerIds'])) {
    return null;
  }

  const ids = raw['playerIds'];

  if (ids.length === 1 && isValidPlayerIdString(ids[0])) {
    return [ids[0]];
  }

  if (
    ids.length === 2 &&
    isValidPlayerIdString(ids[0]) &&
    isValidPlayerIdString(ids[1])
  ) {
    return [ids[0], ids[1]];
  }

  return null;
}

function sanitizeMatchScore(raw: unknown): MatchScore | undefined | null {
  if (raw === undefined) {
    return undefined;
  }

  if (!isRecord(raw)) {
    return null;
  }

  const teamAScore = raw['teamAScore'];
  const teamBScore = raw['teamBScore'];
  const updatedAt = raw['updatedAt'];

  if (!isFiniteNumber(teamAScore) || !isFiniteNumber(teamBScore)) {
    return null;
  }

  return {
    teamAScore: clampInt(teamAScore, 0, MAX_SCORE_VALUE),
    teamBScore: clampInt(teamBScore, 0, MAX_SCORE_VALUE),
    updatedAt: isFiniteNumber(updatedAt) ? updatedAt : Date.now(),
  };
}

function sanitizeRound(raw: unknown, expectedIndex: number): Round | null {
  if (!isRecord(raw)) {
    return null;
  }

  const roundIndex = raw['roundIndex'];
  const matchesRaw = raw['matches'];
  const restingRaw = raw['restingPlayerIds'];

  if (
    !isFiniteNumber(roundIndex) ||
    !Number.isInteger(roundIndex) ||
    roundIndex !== expectedIndex ||
    !Array.isArray(matchesRaw) ||
    matchesRaw.length === 0 ||
    matchesRaw.length > ALL_COURT_IDS.length ||
    !Array.isArray(restingRaw) ||
    restingRaw.length > MAX_PLAYERS
  ) {
    return null;
  }

  const seenCourts = new Set<CourtId>();
  const seenPlayersInRound = new Set<string>();
  const matches: CourtMatch[] = [];

  for (const rawMatch of matchesRaw) {
    if (!isRecord(rawMatch)) {
      return null;
    }

    const matchId = rawMatch['matchId'];
    const courtId = rawMatch['courtId'];
    const teamAIds = sanitizeTeamIds(rawMatch['teamA']);
    const teamBIds = sanitizeTeamIds(rawMatch['teamB']);
    const score = sanitizeMatchScore(rawMatch['score']);

    if (
      !isCourtId(courtId) ||
      seenCourts.has(courtId) ||
      typeof matchId !== 'string' ||
      matchId !== `r${expectedIndex}-${courtId}` ||
      !teamAIds ||
      !teamBIds ||
      score === null
    ) {
      return null;
    }

    for (const playerId of [...teamAIds, ...teamBIds]) {
      if (seenPlayersInRound.has(playerId)) {
        return null;
      }

      seenPlayersInRound.add(playerId);
    }

    seenCourts.add(courtId);

    const match: {
      matchId: string;
      courtId: CourtId;
      teamA: {
        readonly playerIds: readonly [string] | readonly [string, string];
      };
      teamB: {
        readonly playerIds: readonly [string] | readonly [string, string];
      };
      score?: MatchScore;
    } = {
      matchId,
      courtId,
      teamA: { playerIds: teamAIds },
      teamB: { playerIds: teamBIds },
    };

    if (score !== undefined) {
      match.score = score;
    }

    matches.push(match);
  }

  const restingPlayerIds: string[] = [];

  for (const id of restingRaw) {
    if (!isValidPlayerIdString(id) || seenPlayersInRound.has(id)) {
      return null;
    }

    seenPlayersInRound.add(id);
    restingPlayerIds.push(id);
  }

  return {
    roundIndex: expectedIndex,
    matches,
    restingPlayerIds,
  };
}

export function toPersistedState(state: SessionState): PersistedSessionState {
  return {
    players: state.players,
    config: state.config,
    rounds: state.rounds,
    currentRoundIndex: state.currentRoundIndex,
    highlightedPlayerId: state.highlightedPlayerId,
    timerEnabled: state.timerEnabled,
    timerRemainingSeconds: state.timerRemainingSeconds,
    nextPlayerSeq: state.nextPlayerSeq,
    playedRoundIndices: state.playedRoundIndices,
  };
}

export function sanitizePersistedState(raw: unknown): PersistedSessionState {
  const defaults = buildDefaultSessionState();

  if (!isRecord(raw)) {
    return toPersistedState(defaults);
  }

  const timerEnabled =
    typeof raw['timerEnabled'] === 'boolean'
      ? raw['timerEnabled']
      : defaults.timerEnabled;

  const config = sanitizeConfig(raw['config']) ?? defaults.config;

  let players: Player[] = defaults.players;
  let playersValid = false;

  if (Array.isArray(raw['players']) && raw['players'].length <= MAX_PLAYERS) {
    const parsedPlayers: Player[] = [];
    const seenIds = new Set<string>();
    const seenNumbers = new Set<number>();
    let valid = true;

    for (const item of raw['players']) {
      const player = sanitizePlayer(item, config.targetRounds);

      if (!player || seenIds.has(player.id) || seenNumbers.has(player.number)) {
        valid = false;
        break;
      }

      seenIds.add(player.id);
      seenNumbers.add(player.number);
      parsedPlayers.push(player);
    }

    if (valid) {
      players = parsedPlayers;
      playersValid = true;
    }
  }

  let rounds: Round[] | null = null;

  if (
    playersValid &&
    Array.isArray(raw['rounds']) &&
    raw['rounds'].length <= config.targetRounds
  ) {
    const parsedRounds: Round[] = [];
    let valid = true;

    for (let idx = 0; idx < raw['rounds'].length; idx += 1) {
      const round = sanitizeRound(raw['rounds'][idx], idx);

      if (!round) {
        valid = false;
        break;
      }

      parsedRounds.push(round);
    }

    if (
      valid &&
      parsedRounds.length <= config.targetRounds &&
      parsedRounds.every((r, idx) => r.roundIndex === idx) &&
      roundsMatchConfig(parsedRounds, players, config)
    ) {
      rounds = parsedRounds;
    }
  }

  if (rounds === null || rounds.length === 0) {
    players = players.map(stripPlayerJoinMetadata);
  }

  const finalRounds = rounds ?? generateSchedule(players, config);

  const rawRoundIndex = raw['currentRoundIndex'];
  const currentRoundIndex = isFiniteNumber(rawRoundIndex)
    ? clampRound(rawRoundIndex, finalRounds.length)
    : 0;

  const playerIdSet = new Set(players.map((p) => p.id));
  const rawHighlight = raw['highlightedPlayerId'];
  const highlightedPlayerId =
    typeof rawHighlight === 'string' && playerIdSet.has(rawHighlight)
      ? rawHighlight
      : null;

  const rawTimerRemaining = raw['timerRemainingSeconds'];
  const timerRemainingSeconds = isFiniteNumber(rawTimerRemaining)
    ? clampInt(rawTimerRemaining, 0, MAX_TIMER_SECONDS)
    : config.timerSeconds;

  const minNextSeq = computeMinNextPlayerSeq(players, finalRounds);
  const rawNextPlayerSeq = raw['nextPlayerSeq'];
  const nextPlayerSeq = isFiniteNumber(rawNextPlayerSeq)
    ? Math.max(minNextSeq, clampInt(rawNextPlayerSeq, 1, MAX_PLAYER_NUMBER))
    : minNextSeq;

  const rawPlayedIndices = raw['playedRoundIndices'];
  const playedRoundIndices =
    rounds !== null && Array.isArray(rawPlayedIndices)
      ? prunePlayedRoundIndices(
          rawPlayedIndices.filter((item): item is number =>
            isFiniteNumber(item),
          ),
          finalRounds.length,
        )
      : [];

  return {
    players,
    config,
    rounds: finalRounds,
    currentRoundIndex,
    highlightedPlayerId,
    timerEnabled,
    timerRemainingSeconds,
    nextPlayerSeq,
    playedRoundIndices,
  };
}

const memoryBackingStore = new Map<string, string>();

const memoryStorage: StateStorage = {
  getItem: (name) => memoryBackingStore.get(name) ?? null,
  setItem: (name, value) => {
    memoryBackingStore.set(name, value);
  },
  removeItem: (name) => {
    memoryBackingStore.delete(name);
  },
};

function getSafeStorage(): StateStorage {
  if (typeof window === 'undefined') {
    return memoryStorage;
  }

  try {
    if (typeof window.localStorage !== 'undefined') {
      return window.localStorage;
    }
  } catch {
    // Fall back when accessing the localStorage getter throws SecurityError.
  }

  return memoryStorage;
}

export function createSafePersistStorage(
  persistWriteGate: PersistWriteGate,
): PersistStorage<PersistedSessionState> | undefined {
  const base = createJSONStorage<PersistedSessionState>(() => getSafeStorage());

  if (!base) {
    return undefined;
  }

  return {
    getItem: (name) => {
      try {
        return base.getItem(name);
      } catch {
        return null;
      }
    },
    setItem: (name, value) => {
      if (persistWriteGate.isSuppressed()) {
        return;
      }

      try {
        base.setItem(name, value);
      } catch {
        // Ignore storage quota or private browsing errors
      }
    },
    removeItem: (name) => {
      try {
        base.removeItem(name);
      } catch {
        // Ignore storage errors
      }
    },
  };
}
