import { create } from 'zustand';
import {
  createJSONStorage,
  persist,
  type PersistStorage,
  type StateStorage,
} from 'zustand/middleware';
import {
  ALL_COURT_IDS,
  clampRound,
  type CourtId,
  type CourtMatch,
  generateSchedule,
  getEffectiveCourts,
  type MatchMode,
  type MatchScore,
  MAX_PLAYERS,
  MAX_SCORE_VALUE,
  MIN_PLAYERS_BY_MODE,
  type Player,
  regenerateRemainingRounds,
  type Round,
  type SessionConfig,
  type SkillTier,
} from '@/domain';
import { formatDefaultPlayerName, isDefaultPlayerName } from './labels';
import {
  arraysEqual,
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
  stripUnsafeNameChars,
  truncatePlayerName,
} from './playerValidation';
import {
  decodeSessionShare,
  encodeSessionShare,
  type SharedSessionSnapshot,
} from './urlCodec';

export { MAX_TARGET_ROUNDS } from './playerValidation';
export const SESSION_STORAGE_KEY = 'rally-draw-session';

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

type PersistedSessionState = Pick<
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

export const DEFAULT_SESSION_CONFIG: SessionConfig = {
  mode: 'doubles',
  courtIds: ['C1', 'C2'],
  targetRounds: 10,
  timerSeconds: 600,
  balanceTiers: false,
  seed: 1,
};

interface PreLockTailStash {
  readonly expectedPlayerIds: readonly string[];
  readonly tail: readonly Player[];
}

// Preserves custom names and tiers when shrinking and re-expanding the
// player-count slider before any round is locked.
let preLockTailStash: PreLockTailStash | null = null;

// Suppresses per-second localStorage writes during active countdown ticks;
// flushed on pause, zero, or page hide.
let skipPersistWrite = false;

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

function buildDefaultSessionState(): SessionState {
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
    previousSessionBackup: null,
  };
}

export function createInitialSessionState(): SessionState {
  preLockTailStash = null;

  return buildDefaultSessionState();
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

function prunePlayedRoundIndices(
  indices: readonly number[],
  totalRounds: number,
): number[] {
  if (totalRounds <= 0) {
    return [];
  }

  const unique = new Set<number>();

  for (const idx of indices) {
    if (Number.isInteger(idx) && idx >= 0 && idx < totalRounds) {
      unique.add(idx);
    }
  }

  return Array.from(unique).sort((a, b) => a - b);
}

function addPlayedRoundIndex(
  indices: readonly number[],
  index: number,
  totalRounds: number,
): number[] {
  const pruned = prunePlayedRoundIndices(indices, totalRounds);

  if (!Number.isInteger(index) || index < 0 || index >= totalRounds) {
    return pruned;
  }

  if (pruned.includes(index)) {
    return pruned;
  }

  return [...pruned, index].sort((a, b) => a - b);
}

function getLockedRounds(
  rounds: readonly Round[],
  playedRoundIndices: readonly number[] = [],
): Round[] {
  let lastLockedIndex = -1;

  for (let i = 0; i < rounds.length; i += 1) {
    const round = rounds[i];

    if (round?.matches.some((match) => match.score !== undefined)) {
      lastLockedIndex = i;
    }
  }

  for (const idx of playedRoundIndices) {
    if (Number.isInteger(idx) && idx >= 0 && idx < rounds.length) {
      lastLockedIndex = Math.max(lastLockedIndex, idx);
    }
  }

  if (lastLockedIndex < 0) {
    return [];
  }

  return rounds.slice(0, lastLockedIndex + 1);
}

/**
 * Returns the number of locked rounds, where rounds `0..lastLockedIndex`
 * (covering the highest scored or played round index) form the locked prefix.
 */
export function getLockedRoundsCount(
  rounds: readonly Round[],
  playedRoundIndices: readonly number[],
): number {
  return getLockedRounds(rounds, playedRoundIndices).length;
}

function countScheduledGamesForPlayer(
  playerId: string,
  rounds: readonly Round[],
): number {
  let count = 0;

  for (const round of rounds) {
    for (const match of round.matches) {
      if (
        match.teamA.playerIds.includes(playerId) ||
        match.teamB.playerIds.includes(playerId)
      ) {
        count += 1;
      }
    }
  }

  return count;
}

function computeMinActiveEffectiveGames(
  players: readonly Player[],
  lockedRounds: readonly Round[],
): number {
  const activePlayers = players.filter((player) => player.active);

  if (activePlayers.length === 0) {
    return 0;
  }

  const scheduledCounts = new Map<string, number>();

  for (const round of lockedRounds) {
    for (const match of round.matches) {
      for (const playerId of match.teamA.playerIds) {
        scheduledCounts.set(playerId, (scheduledCounts.get(playerId) ?? 0) + 1);
      }

      for (const playerId of match.teamB.playerIds) {
        scheduledCounts.set(playerId, (scheduledCounts.get(playerId) ?? 0) + 1);
      }
    }
  }

  let minEffective = Infinity;

  for (const player of activePlayers) {
    const effective =
      (scheduledCounts.get(player.id) ?? 0) + (player.gamesOffset ?? 0);
    minEffective = Math.min(minEffective, effective);
  }

  return Number.isFinite(minEffective) ? minEffective : 0;
}

function collectReferencedPlayerIds(
  players: readonly Player[],
  rounds: readonly Round[],
): Set<string> {
  const ids = new Set<string>();

  for (const player of players) {
    ids.add(player.id);
  }

  for (const round of rounds) {
    for (const match of round.matches) {
      for (const id of match.teamA.playerIds) {
        ids.add(id);
      }

      for (const id of match.teamB.playerIds) {
        ids.add(id);
      }
    }

    for (const id of round.restingPlayerIds) {
      ids.add(id);
    }
  }

  return ids;
}

function extractNumericSuffix(id: string): number {
  const match = /^p(\d+)$/.exec(id);

  if (!match) {
    return 0;
  }

  const parsed = Number(match[1]);

  return Number.isFinite(parsed) ? parsed : 0;
}

function computeMinNextPlayerSeq(
  players: readonly Player[],
  rounds: readonly Round[],
): number {
  let maxNumber = 0;

  for (const player of players) {
    if (player.number > maxNumber) {
      maxNumber = player.number;
    }

    maxNumber = Math.max(maxNumber, extractNumericSuffix(player.id));
  }

  for (const round of rounds) {
    for (const match of round.matches) {
      for (const id of match.teamA.playerIds) {
        maxNumber = Math.max(maxNumber, extractNumericSuffix(id));
      }

      for (const id of match.teamB.playerIds) {
        maxNumber = Math.max(maxNumber, extractNumericSuffix(id));
      }
    }

    for (const id of round.restingPlayerIds) {
      maxNumber = Math.max(maxNumber, extractNumericSuffix(id));
    }
  }

  return Math.min(MAX_PLAYER_NUMBER, maxNumber + 1);
}

function collectUsedPlayerNumbers(players: readonly Player[]): Set<number> {
  return new Set(players.map((player) => player.number));
}

function createUniquePlayerId(
  existingAndHistoricalIds: Set<string>,
  usedNumbers: Set<number>,
  startingSeq: number,
): { id: string; number: number; nextSeq: number } {
  const start = clampInt(startingSeq, 1, MAX_PLAYER_NUMBER);
  let seq = start;

  while (
    seq <= MAX_PLAYER_NUMBER &&
    (existingAndHistoricalIds.has(`p${seq}`) || usedNumbers.has(seq))
  ) {
    seq += 1;
  }

  if (seq > MAX_PLAYER_NUMBER) {
    seq = 1;

    while (
      seq < start &&
      (existingAndHistoricalIds.has(`p${seq}`) || usedNumbers.has(seq))
    ) {
      seq += 1;
    }
  }

  const id = `p${seq}`;
  existingAndHistoricalIds.add(id);
  usedNumbers.add(seq);

  return {
    id,
    number: seq,
    nextSeq: seq < MAX_PLAYER_NUMBER ? seq + 1 : 1,
  };
}

function stripPlayerJoinMetadata(player: Player): Player {
  if (player.joinedAtRound === undefined && player.gamesOffset === undefined) {
    return player;
  }

  const stripped: {
    id: string;
    number: number;
    name: string;
    tier?: SkillTier;
    active: boolean;
  } = {
    id: player.id,
    number: player.number,
    name: player.name,
    active: player.active,
  };

  if (player.tier !== undefined) {
    stripped.tier = player.tier;
  }

  return stripped;
}

function roundsMatchConfig(
  rounds: readonly Round[],
  players: readonly Player[],
  config: SessionConfig,
): boolean {
  if (rounds.length > config.targetRounds) {
    return false;
  }

  const activeCount = players.filter((p) => p.active).length;
  const effectiveCourts = getEffectiveCourts(
    config.courtIds,
    activeCount,
    config.mode,
  );

  if (effectiveCourts.length > 0 && rounds.length !== config.targetRounds) {
    return false;
  }

  if (rounds.length === 0) {
    return true;
  }

  const expectedPerTeam = config.mode === 'doubles' ? 2 : 1;

  return rounds.every(
    (round) =>
      round.matches.length > 0 &&
      round.matches.every(
        (match) =>
          isCourtId(match.courtId) &&
          match.teamA.playerIds.length === expectedPerTeam &&
          match.teamB.playerIds.length === expectedPerTeam,
      ),
  );
}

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

function toPersistedState(state: SessionState): PersistedSessionState {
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

function sanitizePersistedState(raw: unknown): PersistedSessionState {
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

function createSafePersistStorage():
  PersistStorage<PersistedSessionState> | undefined {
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
      if (skipPersistWrite) {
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

export const useSessionStore = create<SessionStore>()(
  persist(
    (set, get) => ({
      ...createInitialSessionState(),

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
            preLockTailStash = null;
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
                const existingTail =
                  preLockTailStash !== null &&
                  arraysEqual(preLockTailStash.expectedPlayerIds, currentIds)
                    ? preLockTailStash.tail
                    : [];
                preLockTailStash = {
                  expectedPlayerIds: retained.map((p) => p.id),
                  tail: [...newTail, ...existingTail],
                };
              }
            } else if (targetCount > state.players.length) {
              playersChanged = true;
              const appended: Player[] = [...state.players];
              const usedIds = collectReferencedPlayerIds(
                appended,
                state.rounds,
              );
              const usedNumbers = collectUsedPlayerNumbers(appended);
              const lateJoinOffset =
                lockedRounds.length > 0
                  ? Math.min(
                      MAX_GAMES_OFFSET,
                      computeMinActiveEffectiveGames(
                        state.players,
                        lockedRounds,
                      ),
                    )
                  : 0;

              const currentIds = state.players.map((p) => p.id);
              const remainingStash: Player[] =
                !hadLockedRounds &&
                !modeChanged &&
                preLockTailStash !== null &&
                arraysEqual(preLockTailStash.expectedPlayerIds, currentIds)
                  ? [...preLockTailStash.tail]
                  : [];

              while (
                appended.length < targetCount &&
                remainingStash.length > 0
              ) {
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

              if (
                !hadLockedRounds &&
                !modeChanged &&
                remainingStash.length > 0
              ) {
                preLockTailStash = {
                  expectedPlayerIds: appended.map((p) => p.id),
                  tail: remainingStash,
                };
              } else {
                preLockTailStash = null;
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
            modeChanged ||
            courtsChanged ||
            balanceTiersChanged ||
            playersChanged;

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
            previousSessionBackup: advanced
              ? null
              : state.previousSessionBackup,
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

      addPlayer: (name, tier = 'B') => {
        preLockTailStash = null;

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
          const usedIds = collectReferencedPlayerIds(
            state.players,
            state.rounds,
          );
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

          preLockTailStash = null;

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
        preLockTailStash = null;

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
        preLockTailStash = null;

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

          preLockTailStash = null;

          return {
            players: state.players.map((player) => ({
              ...player,
              name: formatDefaultPlayerName(player.number),
            })),
            previousSessionBackup: null,
          };
        });
      },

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

          preLockTailStash = null;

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

        try {
          skipPersistWrite = stillRunning;
          set({
            timerRemainingSeconds: nextRemaining,
            timerRunning: stillRunning,
            timerEndsAt: nextEndsAt,
          });
        } finally {
          skipPersistWrite = false;
        }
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
        const currentConfigTimer = get().config.timerSeconds;
        const targetSeconds =
          seconds !== undefined && Number.isFinite(seconds)
            ? clampInt(seconds, 0, MAX_TIMER_SECONDS)
            : currentConfigTimer;

        set({
          timerRemainingSeconds: targetSeconds,
          timerRunning: false,
          timerEndsAt: null,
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

      importSharedSession: (encodedOrSnapshot) => {
        let snapshot: SharedSessionSnapshot | null = null;

        if (typeof encodedOrSnapshot === 'string') {
          snapshot = decodeSessionShare(encodedOrSnapshot);
        } else {
          try {
            snapshot = decodeSessionShare(
              encodeSessionShare(encodedOrSnapshot),
            );
          } catch {
            snapshot = null;
          }
        }

        if (!snapshot) {
          return false;
        }

        preLockTailStash = null;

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
        const usedProvidedRounds =
          providedRounds !== undefined &&
          roundsMatchConfig(providedRounds, players, config);
        const hadExplicitRounds =
          typeof encodedOrSnapshot === 'string'
            ? providedRounds !== undefined
            : encodedOrSnapshot.rounds !== undefined;
        const rejectedProvidedRounds =
          hadExplicitRounds &&
          !usedProvidedRounds &&
          !(
            typeof encodedOrSnapshot !== 'string' &&
            Array.isArray(encodedOrSnapshot.rounds) &&
            encodedOrSnapshot.rounds.length === 0 &&
            roundsMatchConfig([], players, config)
          );

        if (rejectedProvidedRounds) {
          players = players.map(stripPlayerJoinMetadata);
        }

        const baseRounds: readonly Round[] =
          usedProvidedRounds && providedRounds !== undefined
            ? providedRounds
            : generateSchedule(players, config);
        const importedAt = Date.now();
        const sharedScores = rejectedProvidedRounds
          ? undefined
          : snapshot.scores;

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

        const clampedCurrentRoundIndex = clampRound(
          snapshot.currentRoundIndex,
          rounds.length,
        );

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

        preLockTailStash = null;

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
        preLockTailStash = null;

        set(buildDefaultSessionState());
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

      setHighlightedPlayer: (highlightedPlayerId) => {
        set({ highlightedPlayerId });
      },
    }),
    {
      name: SESSION_STORAGE_KEY,
      version: 0,
      storage: createSafePersistStorage(),
      partialize: (state): PersistedSessionState => toPersistedState(state),
      merge: (persistedState, currentState) => ({
        ...currentState,
        ...sanitizePersistedState(persistedState),
        timerRunning: false,
        timerEndsAt: null,
        previousSessionBackup: null,
      }),
    },
  ),
);
