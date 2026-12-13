import {
  ALL_COURT_IDS,
  type CourtId,
  type CourtMatch,
  type MatchMode,
  type MatchScore,
  MAX_PLAYERS,
  MAX_SCORE_VALUE,
  type Round,
  type SessionConfig,
  type SkillTier,
  sortCourtIds,
} from '@/domain';
import { formatDefaultPlayerName, isDefaultPlayerName } from './i18n';
import {
  arraysEqual,
  clampInt,
  FORBIDDEN_OBJECT_KEYS,
  hasForbiddenObjectKey,
  isAllowedRoundPlayerId,
  isCourtId,
  isFiniteNumber,
  isMatchMode,
  isRecord,
  isSkillTier,
  isValidPlayerIdString,
  MAX_PLAYER_ID_LENGTH,
  MAX_PLAYER_NAME_LENGTH,
  MAX_PLAYER_NUMBER,
  stripUnsafeNameChars,
} from './playerValidation';

export const SHARE_PAYLOAD_VERSION = 2 as const;
export const MAX_SHARE_ENCODED_LENGTH = 16_384;
const MAX_BASE36_COMPACT_PLAYERS = 36;
const MAX_TARGET_ROUNDS = 40;
const MAX_TIMER_SECONDS = 7_200;
const MAX_SEED = 2_147_483_647;
const MAX_SCORE_ENTRIES = 240;
const MATCH_ID_PATTERN = /^r\d{1,3}-C[1-6]$/;
const BASE64URL_PATTERN = /^[A-Za-z0-9_-]+$/;
const COMPACT_PLAYER_TIER_PATTERN = /^([1-9]\d{0,5})([ABC])$/;

export interface SharedPlayerSnapshot {
  readonly id: string;
  readonly number: number;
  readonly name: string;
  readonly tier?: SkillTier;
  readonly active: boolean;
  readonly joinedAtRound?: number;
  readonly gamesOffset?: number;
}

export interface SharedScoreEntry {
  readonly a: number;
  readonly b: number;
}

export interface SharedSessionSnapshot {
  readonly v: 2;
  readonly config: SessionConfig;
  readonly players: readonly SharedPlayerSnapshot[];
  readonly currentRoundIndex: number;
  readonly rounds?: readonly Round[];
  readonly scores?: Record<string, SharedScoreEntry>;
}

function bytesToBase64Url(bytes: Uint8Array): string {
  let binary = '';

  for (const byte of bytes) {
    binary += String.fromCharCode(byte);
  }

  return btoa(binary)
    .replace(/\+/g, '-')
    .replace(/\//g, '_')
    .replace(/=+$/, '');
}

function base64UrlToBytes(encoded: string): Uint8Array | null {
  if (
    encoded.length === 0 ||
    encoded.length > MAX_SHARE_ENCODED_LENGTH ||
    !BASE64URL_PATTERN.test(encoded)
  ) {
    return null;
  }

  const padded = encoded
    .replace(/-/g, '+')
    .replace(/_/g, '/')
    .padEnd(Math.ceil(encoded.length / 4) * 4, '=');

  try {
    const binary = atob(padded);
    const bytes = new Uint8Array(binary.length);

    for (let i = 0; i < binary.length; i += 1) {
      bytes[i] = binary.charCodeAt(i);
    }

    return bytes;
  } catch {
    return null;
  }
}

export function extractScoresFromRounds(
  rounds: readonly Round[],
): Record<string, SharedScoreEntry> {
  const scores: Record<string, SharedScoreEntry> = {};

  for (const round of rounds) {
    for (const match of round.matches) {
      if (match.score) {
        scores[match.matchId] = {
          a: clampInt(match.score.teamAScore, 0, MAX_SCORE_VALUE),
          b: clampInt(match.score.teamBScore, 0, MAX_SCORE_VALUE),
        };
      }
    }
  }

  return scores;
}

function normalizeTeamIds(
  ids: readonly unknown[],
): readonly [string] | readonly [string, string] | null {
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

function normalizeSnapshotForEncode(
  snapshot: SharedSessionSnapshot,
): SharedSessionSnapshot {
  const targetRounds = clampInt(
    Number.isFinite(snapshot.config.targetRounds)
      ? snapshot.config.targetRounds
      : 0,
    0,
    MAX_TARGET_ROUNDS,
  );
  const config: SessionConfig = {
    mode: snapshot.config.mode,
    courtIds: sortCourtIds(snapshot.config.courtIds),
    targetRounds,
    timerSeconds: clampInt(
      Number.isFinite(snapshot.config.timerSeconds)
        ? snapshot.config.timerSeconds
        : 600,
      0,
      MAX_TIMER_SECONDS,
    ),
    balanceTiers: Boolean(snapshot.config.balanceTiers),
    seed: clampInt(
      Number.isFinite(snapshot.config.seed) ? snapshot.config.seed : 1,
      0,
      MAX_SEED,
    ),
  };

  const players: SharedPlayerSnapshot[] = snapshot.players
    .slice(0, MAX_PLAYERS)
    .map((player) => {
      const compact: {
        id: string;
        number: number;
        name: string;
        tier?: SkillTier;
        active: boolean;
        joinedAtRound?: number;
        gamesOffset?: number;
      } = {
        id: player.id.slice(0, MAX_PLAYER_ID_LENGTH),
        number: clampInt(
          Number.isFinite(player.number) ? player.number : 1,
          1,
          MAX_PLAYER_NUMBER,
        ),
        name:
          stripUnsafeNameChars(player.name)
            .trim()
            .slice(0, MAX_PLAYER_NAME_LENGTH) || 'Player',
        active: Boolean(player.active),
      };

      if (player.tier !== undefined) {
        compact.tier = player.tier;
      }

      if (
        player.joinedAtRound !== undefined &&
        Number.isFinite(player.joinedAtRound)
      ) {
        compact.joinedAtRound = clampInt(
          player.joinedAtRound,
          0,
          MAX_TARGET_ROUNDS,
        );
      }

      if (
        player.gamesOffset !== undefined &&
        Number.isFinite(player.gamesOffset)
      ) {
        compact.gamesOffset = clampInt(player.gamesOffset, 0, 100);
      }

      return compact;
    });

  const normalizedScores: Record<string, SharedScoreEntry> = {};

  if (snapshot.rounds !== undefined) {
    for (const round of snapshot.rounds.slice(0, MAX_TARGET_ROUNDS)) {
      for (const match of round.matches) {
        if (
          match.score &&
          MATCH_ID_PATTERN.test(match.matchId) &&
          Number.isFinite(match.score.teamAScore) &&
          Number.isFinite(match.score.teamBScore)
        ) {
          normalizedScores[match.matchId] = {
            a: clampInt(match.score.teamAScore, 0, MAX_SCORE_VALUE),
            b: clampInt(match.score.teamBScore, 0, MAX_SCORE_VALUE),
          };
        }
      }
    }
  }

  if (snapshot.scores) {
    for (const [matchId, entry] of Object.entries(snapshot.scores)) {
      if (
        MATCH_ID_PATTERN.test(matchId) &&
        Number.isFinite(entry.a) &&
        Number.isFinite(entry.b)
      ) {
        normalizedScores[matchId] = {
          a: clampInt(entry.a, 0, MAX_SCORE_VALUE),
          b: clampInt(entry.b, 0, MAX_SCORE_VALUE),
        };
      }
    }
  }

  const normalizedRounds: Round[] | undefined =
    snapshot.rounds !== undefined
      ? snapshot.rounds.slice(0, MAX_TARGET_ROUNDS).map((round) => ({
          roundIndex: clampInt(
            Number.isFinite(round.roundIndex) ? round.roundIndex : 0,
            0,
            MAX_TARGET_ROUNDS,
          ),
          matches: round.matches.map((match) => ({
            matchId: match.matchId,
            courtId: match.courtId,
            teamA: {
              playerIds: [...match.teamA.playerIds],
            },
            teamB: {
              playerIds: [...match.teamB.playerIds],
            },
          })),
          restingPlayerIds: [...round.restingPlayerIds],
        }))
      : undefined;

  const maxRoundIndex = targetRounds > 0 ? targetRounds - 1 : 0;
  const currentRoundIndex = clampInt(
    Number.isFinite(snapshot.currentRoundIndex)
      ? snapshot.currentRoundIndex
      : 0,
    0,
    maxRoundIndex,
  );

  const result: {
    v: 2;
    config: SessionConfig;
    players: readonly SharedPlayerSnapshot[];
    currentRoundIndex: number;
    rounds?: readonly Round[];
    scores?: Record<string, SharedScoreEntry>;
  } = {
    v: SHARE_PAYLOAD_VERSION,
    config,
    players,
    currentRoundIndex,
  };

  if (normalizedRounds !== undefined) {
    result.rounds = normalizedRounds;
  }

  if (Object.keys(normalizedScores).length > 0) {
    result.scores = normalizedScores;
  }

  return result;
}

type CompactPlayerEntry = number | string | readonly (string | number | null)[];

function encodeCompactPlayer(player: SharedPlayerSnapshot): CompactPlayerEntry {
  const hasDefaultName = isDefaultPlayerName(player.name, player.number);
  const isDefaultIdentity =
    player.id === `p${player.number}` &&
    hasDefaultName &&
    player.active &&
    player.joinedAtRound === undefined &&
    player.gamesOffset === undefined;

  if (isDefaultIdentity) {
    if (player.tier === 'B') {
      return player.number;
    }

    if (player.tier === 'A' || player.tier === 'C') {
      return `${player.number}${player.tier}`;
    }
  }

  const tuple: (string | number | null)[] = [
    player.id === `p${player.number}` ? '' : player.id,
    player.number,
    hasDefaultName ? '' : player.name,
    player.tier ?? '',
    player.active ? 1 : 0,
  ];

  if (player.gamesOffset !== undefined) {
    tuple.push(player.joinedAtRound ?? null, player.gamesOffset);
  } else if (player.joinedAtRound !== undefined) {
    tuple.push(player.joinedAtRound);
  }

  return tuple;
}

type CompactMatchTuple =
  | readonly [
      number,
      readonly (number | string)[],
      readonly (number | string)[],
    ]
  | readonly [
      number,
      readonly (number | string)[],
      readonly (number | string)[],
      string,
    ];

type CompactRoundEntry =
  | string
  | readonly [string, string | readonly (number | string)[]]
  | readonly [readonly CompactMatchTuple[], readonly (number | string)[]]
  | readonly [
      readonly CompactMatchTuple[],
      readonly (number | string)[],
      number,
    ];

function encodeCompactRounds(
  rounds: readonly Round[],
  players: readonly SharedPlayerSnapshot[],
  mode: MatchMode,
): CompactRoundEntry[] {
  const playerIndexById = new Map<string, number>();

  for (let idx = 0; idx < players.length; idx += 1) {
    const player = players[idx];

    if (player) {
      playerIndexById.set(player.id, idx);
    }
  }

  const expectedTeamSize = mode === 'doubles' ? 2 : 1;
  // Single-character base-36 indices (0-9, a-z) only represent up to 36 players.
  const canUseBase36Indices = players.length <= MAX_BASE36_COMPACT_PLAYERS;

  return rounds.map((round, idx) => {
    const playingSet = new Set<string>();
    let canUseCompactMatchString =
      canUseBase36Indices && round.roundIndex === idx;

    for (const match of round.matches) {
      if (
        match.matchId !== `r${idx}-${match.courtId}` ||
        match.teamA.playerIds.length !== expectedTeamSize ||
        match.teamB.playerIds.length !== expectedTeamSize
      ) {
        canUseCompactMatchString = false;
      }

      for (const id of [...match.teamA.playerIds, ...match.teamB.playerIds]) {
        playingSet.add(id);

        if (!playerIndexById.has(id)) {
          canUseCompactMatchString = false;
        }
      }
    }

    if (canUseCompactMatchString) {
      const matchStr = round.matches
        .map((match) => {
          const courtDigit = match.courtId.slice(1);
          const teamDigits = [
            ...match.teamA.playerIds,
            ...match.teamB.playerIds,
          ]
            .map((id) => playerIndexById.get(id)!.toString(36))
            .join('');

          return `${courtDigit}${teamDigits}`;
        })
        .join('');

      const defaultRest = players
        .filter((p) => p.active && !playingSet.has(p.id))
        .map((p) => p.id);

      if (arraysEqual(round.restingPlayerIds, defaultRest)) {
        return matchStr;
      }

      if (round.restingPlayerIds.every((id) => playerIndexById.has(id))) {
        const restStr = round.restingPlayerIds
          .map((id) => playerIndexById.get(id)!.toString(36))
          .join('');

        return [matchStr, restStr];
      }

      return [
        matchStr,
        round.restingPlayerIds.map((id) => playerIndexById.get(id) ?? id),
      ];
    }

    const encodedMatches: CompactMatchTuple[] = round.matches.map((match) => {
      const courtNum = Number(match.courtId.slice(1));
      const teamA = match.teamA.playerIds.map(
        (id) => playerIndexById.get(id) ?? id,
      );
      const teamB = match.teamB.playerIds.map(
        (id) => playerIndexById.get(id) ?? id,
      );
      const defaultMatchId = `r${round.roundIndex}-${match.courtId}`;

      return match.matchId === defaultMatchId
        ? [courtNum, teamA, teamB]
        : [courtNum, teamA, teamB, match.matchId];
    });
    const encodedRest = round.restingPlayerIds.map(
      (id) => playerIndexById.get(id) ?? id,
    );

    if (round.roundIndex === idx) {
      return [encodedMatches, encodedRest];
    }

    return [encodedMatches, encodedRest, round.roundIndex];
  });
}

/**
 * Normalizes and clamps snapshot fields into the compact v2 base64url wire
 * format (`w: 2`).
 *
 * Throws an `Error` if the encoded string exceeds `MAX_SHARE_ENCODED_LENGTH`.
 */
export function encodeSessionShare(snapshot: SharedSessionSnapshot): string {
  const normalized = normalizeSnapshotForEncode(snapshot);
  const wire: Record<string, unknown> = {
    w: SHARE_PAYLOAD_VERSION,
    c: [
      normalized.config.mode === 'singles' ? 1 : 0,
      normalized.config.courtIds.map((courtId) => Number(courtId.slice(1))),
      normalized.config.targetRounds,
      normalized.config.timerSeconds,
      normalized.config.balanceTiers ? 1 : 0,
      normalized.config.seed,
    ],
    p: normalized.players.map(encodeCompactPlayer),
    i: normalized.currentRoundIndex,
  };

  if (normalized.rounds !== undefined) {
    wire['r'] = encodeCompactRounds(
      normalized.rounds,
      normalized.players,
      normalized.config.mode,
    );
  }

  if (normalized.scores !== undefined) {
    const compactScores: Record<string, readonly [number, number]> = {};

    for (const [matchId, entry] of Object.entries(normalized.scores)) {
      compactScores[matchId] = [entry.a, entry.b];
    }

    wire['s'] = compactScores;
  }

  const json = JSON.stringify(wire);
  const bytes = new TextEncoder().encode(json);
  const encoded = bytesToBase64Url(bytes);

  if (encoded.length > MAX_SHARE_ENCODED_LENGTH) {
    throw new Error('Encoded session share exceeds maximum allowed length');
  }

  return encoded;
}

function validateConfig(rawConfig: unknown): SessionConfig | null {
  if (!isRecord(rawConfig) || hasForbiddenObjectKey(rawConfig)) {
    return null;
  }

  if (!isMatchMode(rawConfig['mode'])) {
    return null;
  }

  if (!Array.isArray(rawConfig['courtIds'])) {
    return null;
  }

  const verifiedCourts: CourtId[] = [];

  for (const item of rawConfig['courtIds']) {
    if (!isCourtId(item)) {
      return null;
    }

    verifiedCourts.push(item);
  }

  if (
    !isFiniteNumber(rawConfig['targetRounds']) ||
    !isFiniteNumber(rawConfig['timerSeconds']) ||
    typeof rawConfig['balanceTiers'] !== 'boolean' ||
    !isFiniteNumber(rawConfig['seed'])
  ) {
    return null;
  }

  return {
    mode: rawConfig['mode'],
    courtIds: sortCourtIds(verifiedCourts),
    targetRounds: clampInt(rawConfig['targetRounds'], 0, MAX_TARGET_ROUNDS),
    timerSeconds: clampInt(rawConfig['timerSeconds'], 0, MAX_TIMER_SECONDS),
    balanceTiers: rawConfig['balanceTiers'],
    seed: clampInt(rawConfig['seed'], 0, MAX_SEED),
  };
}

function validatePlayers(rawPlayers: unknown): SharedPlayerSnapshot[] | null {
  if (!Array.isArray(rawPlayers) || rawPlayers.length > MAX_PLAYERS) {
    return null;
  }

  const seenIds = new Set<string>();
  const seenNumbers = new Set<number>();
  const players: SharedPlayerSnapshot[] = [];

  for (const item of rawPlayers) {
    if (!isRecord(item) || hasForbiddenObjectKey(item)) {
      return null;
    }

    const rawId = item['id'];
    const rawNumber = item['number'];
    const rawName = item['name'];
    const rawTier = item['tier'];
    const rawActive = item['active'];
    const rawJoinedAt = item['joinedAtRound'];
    const rawGamesOffset = item['gamesOffset'];

    if (!isValidPlayerIdString(rawId) || seenIds.has(rawId)) {
      return null;
    }

    if (!isFiniteNumber(rawNumber)) {
      return null;
    }

    const playerNumber = clampInt(rawNumber, 1, MAX_PLAYER_NUMBER);

    if (seenNumbers.has(playerNumber)) {
      return null;
    }

    if (typeof rawName !== 'string') {
      return null;
    }

    const trimmedName = stripUnsafeNameChars(rawName)
      .trim()
      .slice(0, MAX_PLAYER_NAME_LENGTH);

    if (trimmedName.length === 0) {
      return null;
    }

    if (rawTier !== undefined && !isSkillTier(rawTier)) {
      return null;
    }

    if (typeof rawActive !== 'boolean') {
      return null;
    }

    if (rawJoinedAt !== undefined && !isFiniteNumber(rawJoinedAt)) {
      return null;
    }

    if (rawGamesOffset !== undefined && !isFiniteNumber(rawGamesOffset)) {
      return null;
    }

    seenIds.add(rawId);
    seenNumbers.add(playerNumber);

    const validated: {
      id: string;
      number: number;
      name: string;
      tier?: SkillTier;
      active: boolean;
      joinedAtRound?: number;
      gamesOffset?: number;
    } = {
      id: rawId,
      number: playerNumber,
      name: trimmedName,
      active: rawActive,
    };

    if (rawTier !== undefined) {
      validated.tier = rawTier;
    }

    if (rawJoinedAt !== undefined) {
      validated.joinedAtRound = clampInt(rawJoinedAt, 0, MAX_TARGET_ROUNDS);
    }

    if (rawGamesOffset !== undefined) {
      validated.gamesOffset = clampInt(rawGamesOffset, 0, 100);
    }

    players.push(validated);
  }

  return players;
}

function validateScores(
  rawScores: unknown,
): Record<string, SharedScoreEntry> | undefined | null {
  if (rawScores === undefined) {
    return undefined;
  }

  if (!isRecord(rawScores) || hasForbiddenObjectKey(rawScores)) {
    return null;
  }

  const entries = Object.entries(rawScores);

  if (entries.length > MAX_SCORE_ENTRIES) {
    return null;
  }

  const scores: Record<string, SharedScoreEntry> = {};

  for (const [matchId, value] of entries) {
    if (!MATCH_ID_PATTERN.test(matchId) || !isRecord(value)) {
      return null;
    }

    if (hasForbiddenObjectKey(value)) {
      return null;
    }

    const rawA = value['a'];
    const rawB = value['b'];

    if (!isFiniteNumber(rawA) || !isFiniteNumber(rawB)) {
      return null;
    }

    scores[matchId] = {
      a: clampInt(rawA, 0, MAX_SCORE_VALUE),
      b: clampInt(rawB, 0, MAX_SCORE_VALUE),
    };
  }

  return scores;
}

function validateLegacyMatchScore(
  rawScore: unknown,
): MatchScore | undefined | null {
  if (rawScore === undefined) {
    return undefined;
  }

  if (!isRecord(rawScore) || hasForbiddenObjectKey(rawScore)) {
    return null;
  }

  const teamAScore = rawScore['teamAScore'];
  const teamBScore = rawScore['teamBScore'];
  const updatedAt = rawScore['updatedAt'];

  if (!isFiniteNumber(teamAScore) || !isFiniteNumber(teamBScore)) {
    return null;
  }

  if (updatedAt !== undefined && !isFiniteNumber(updatedAt)) {
    return null;
  }

  return {
    teamAScore: clampInt(teamAScore, 0, MAX_SCORE_VALUE),
    teamBScore: clampInt(teamBScore, 0, MAX_SCORE_VALUE),
    updatedAt: isFiniteNumber(updatedAt) ? updatedAt : 0,
  };
}

function validateLegacyRounds(
  rawRounds: unknown,
  knownPlayerIds: ReadonlySet<string>,
  mode: MatchMode,
): Round[] | undefined | null {
  if (rawRounds === undefined) {
    return undefined;
  }

  if (!Array.isArray(rawRounds) || rawRounds.length > MAX_TARGET_ROUNDS) {
    return null;
  }

  const expectedTeamSize = mode === 'doubles' ? 2 : 1;
  const rounds: Round[] = [];

  for (let idx = 0; idx < rawRounds.length; idx += 1) {
    const rawRound: unknown = (rawRounds as unknown[])[idx];

    if (!isRecord(rawRound) || hasForbiddenObjectKey(rawRound)) {
      return null;
    }

    const roundIndex = rawRound['roundIndex'];
    const rawMatches = rawRound['matches'];
    const rawResting = rawRound['restingPlayerIds'];

    if (
      !isFiniteNumber(roundIndex) ||
      !Number.isInteger(roundIndex) ||
      roundIndex !== idx ||
      !Array.isArray(rawMatches) ||
      rawMatches.length === 0 ||
      rawMatches.length > ALL_COURT_IDS.length ||
      !Array.isArray(rawResting) ||
      rawResting.length > MAX_PLAYERS
    ) {
      return null;
    }

    const seenInRound = new Set<string>();
    const seenCourtsInRound = new Set<CourtId>();
    const matches: CourtMatch[] = [];

    for (const rawMatch of rawMatches) {
      if (!isRecord(rawMatch) || hasForbiddenObjectKey(rawMatch)) {
        return null;
      }

      const matchId = rawMatch['matchId'];
      const courtId = rawMatch['courtId'];
      const rawTeamA = rawMatch['teamA'];
      const rawTeamB = rawMatch['teamB'];
      const validatedScore = validateLegacyMatchScore(rawMatch['score']);

      if (
        typeof matchId !== 'string' ||
        matchId.trim().length === 0 ||
        matchId.length > MAX_PLAYER_ID_LENGTH ||
        FORBIDDEN_OBJECT_KEYS.has(matchId) ||
        !isCourtId(courtId) ||
        seenCourtsInRound.has(courtId) ||
        !isRecord(rawTeamA) ||
        !isRecord(rawTeamB) ||
        hasForbiddenObjectKey(rawTeamA) ||
        hasForbiddenObjectKey(rawTeamB) ||
        !Array.isArray(rawTeamA['playerIds']) ||
        !Array.isArray(rawTeamB['playerIds']) ||
        validatedScore === null
      ) {
        return null;
      }

      const teamAIds = normalizeTeamIds(rawTeamA['playerIds']);
      const teamBIds = normalizeTeamIds(rawTeamB['playerIds']);

      if (
        !teamAIds ||
        !teamBIds ||
        teamAIds.length !== expectedTeamSize ||
        teamBIds.length !== expectedTeamSize
      ) {
        return null;
      }

      for (const playerId of [...teamAIds, ...teamBIds]) {
        if (
          !isAllowedRoundPlayerId(playerId, knownPlayerIds) ||
          seenInRound.has(playerId)
        ) {
          return null;
        }

        seenInRound.add(playerId);
      }

      seenCourtsInRound.add(courtId);

      const match: {
        matchId: string;
        courtId: CourtId;
        teamA: CourtMatch['teamA'];
        teamB: CourtMatch['teamB'];
        score?: MatchScore;
      } = {
        matchId,
        courtId,
        teamA: { playerIds: teamAIds },
        teamB: { playerIds: teamBIds },
      };

      if (validatedScore !== undefined) {
        match.score = validatedScore;
      }

      matches.push(match);
    }

    const restingPlayerIds: string[] = [];

    for (const id of rawResting) {
      if (
        !isValidPlayerIdString(id) ||
        !isAllowedRoundPlayerId(id, knownPlayerIds) ||
        seenInRound.has(id)
      ) {
        return null;
      }

      seenInRound.add(id);
      restingPlayerIds.push(id);
    }

    rounds.push({
      roundIndex: idx,
      matches,
      restingPlayerIds,
    });
  }

  return rounds;
}

function validateCompactConfig(rawConfig: unknown): SessionConfig | null {
  if (!Array.isArray(rawConfig) || rawConfig.length !== 6) {
    return null;
  }

  const [
    rawModeBit,
    rawCourtNumbers,
    rawTargetRounds,
    rawTimerSeconds,
    rawBalanceBit,
    rawSeed,
  ] = rawConfig as unknown[];

  if (rawModeBit !== 0 && rawModeBit !== 1) {
    return null;
  }

  if (!Array.isArray(rawCourtNumbers)) {
    return null;
  }

  const courts: CourtId[] = [];

  for (const num of rawCourtNumbers) {
    if (!isFiniteNumber(num) || !Number.isInteger(num) || num < 1 || num > 6) {
      return null;
    }

    const courtId = `C${num}` as CourtId;

    if (!isCourtId(courtId)) {
      return null;
    }

    courts.push(courtId);
  }

  if (
    !isFiniteNumber(rawTargetRounds) ||
    !isFiniteNumber(rawTimerSeconds) ||
    (rawBalanceBit !== 0 &&
      rawBalanceBit !== 1 &&
      typeof rawBalanceBit !== 'boolean') ||
    !isFiniteNumber(rawSeed)
  ) {
    return null;
  }

  return {
    mode: rawModeBit === 1 ? 'singles' : 'doubles',
    courtIds: sortCourtIds(courts),
    targetRounds: clampInt(rawTargetRounds, 0, MAX_TARGET_ROUNDS),
    timerSeconds: clampInt(rawTimerSeconds, 0, MAX_TIMER_SECONDS),
    balanceTiers: Boolean(rawBalanceBit),
    seed: clampInt(rawSeed, 0, MAX_SEED),
  };
}

function validateCompactPlayers(
  rawPlayers: unknown,
): SharedPlayerSnapshot[] | null {
  if (!Array.isArray(rawPlayers) || rawPlayers.length > MAX_PLAYERS) {
    return null;
  }

  const seenIds = new Set<string>();
  const seenNumbers = new Set<number>();
  const players: SharedPlayerSnapshot[] = [];

  for (const item of rawPlayers) {
    let player: SharedPlayerSnapshot;

    if (typeof item === 'number') {
      if (!Number.isInteger(item) || item < 1 || item > MAX_PLAYER_NUMBER) {
        return null;
      }

      player = {
        id: `p${item}`,
        number: item,
        name: formatDefaultPlayerName(item),
        tier: 'B',
        active: true,
      };
    } else if (typeof item === 'string') {
      const match = COMPACT_PLAYER_TIER_PATTERN.exec(item);

      if (!match) {
        return null;
      }

      const num = Number(match[1]);
      const tier = match[2];

      if (!isSkillTier(tier) || num < 1 || num > MAX_PLAYER_NUMBER) {
        return null;
      }

      player = {
        id: `p${num}`,
        number: num,
        name: formatDefaultPlayerName(num),
        tier,
        active: true,
      };
    } else if (Array.isArray(item)) {
      if (item.length < 4 || item.length > 7) {
        return null;
      }

      const rawId: unknown = item[0];
      const rawNumber: unknown = item[1];
      const rawName: unknown = item[2];
      const rawTier: unknown = item[3];
      const rawActive: unknown = item.length >= 5 ? item[4] : 1;
      const rawJoinedAt: unknown = item.length >= 6 ? item[5] : null;
      const rawGamesOffset: unknown = item.length >= 7 ? item[6] : null;

      if (typeof rawId !== 'string' || !isFiniteNumber(rawNumber)) {
        return null;
      }

      const num = clampInt(rawNumber, 1, MAX_PLAYER_NUMBER);
      const id = rawId === '' ? `p${num}` : rawId;

      if (!isValidPlayerIdString(id)) {
        return null;
      }

      if (typeof rawName !== 'string') {
        return null;
      }

      const name =
        rawName === ''
          ? formatDefaultPlayerName(num)
          : stripUnsafeNameChars(rawName)
              .trim()
              .slice(0, MAX_PLAYER_NAME_LENGTH);

      if (name.length === 0) {
        return null;
      }

      if (rawTier !== '' && !isSkillTier(rawTier)) {
        return null;
      }

      if (
        rawActive !== 0 &&
        rawActive !== 1 &&
        typeof rawActive !== 'boolean'
      ) {
        return null;
      }

      if (
        rawJoinedAt !== null &&
        rawJoinedAt !== undefined &&
        !isFiniteNumber(rawJoinedAt)
      ) {
        return null;
      }

      if (
        rawGamesOffset !== null &&
        rawGamesOffset !== undefined &&
        !isFiniteNumber(rawGamesOffset)
      ) {
        return null;
      }

      const built: {
        id: string;
        number: number;
        name: string;
        tier?: SkillTier;
        active: boolean;
        joinedAtRound?: number;
        gamesOffset?: number;
      } = {
        id,
        number: num,
        name,
        active: Boolean(rawActive),
      };

      if (rawTier !== '') {
        built.tier = rawTier;
      }

      if (rawJoinedAt !== null && rawJoinedAt !== undefined) {
        built.joinedAtRound = clampInt(rawJoinedAt, 0, MAX_TARGET_ROUNDS);
      }

      if (rawGamesOffset !== null && rawGamesOffset !== undefined) {
        built.gamesOffset = clampInt(rawGamesOffset, 0, 100);
      }

      player = built;
    } else {
      return null;
    }

    if (seenIds.has(player.id) || seenNumbers.has(player.number)) {
      return null;
    }

    seenIds.add(player.id);
    seenNumbers.add(player.number);
    players.push(player);
  }

  return players;
}

function parseBase36PlayerIndex(
  char: string,
  playerCount: number,
): number | null {
  if (!/^[0-9a-z]$/.test(char)) {
    return null;
  }

  const parsed = Number.parseInt(char, 36);

  if (!Number.isInteger(parsed) || parsed < 0 || parsed >= playerCount) {
    return null;
  }

  return parsed;
}

function parseCompactMatchString(
  matchStr: string,
  roundIndex: number,
  expectedTeamSize: number,
  players: readonly SharedPlayerSnapshot[],
  seenCourtsInRound: Set<CourtId>,
  seenInRound: Set<string>,
): CourtMatch[] | null {
  const chunkLength = 1 + expectedTeamSize * 2;

  if (
    matchStr.length === 0 ||
    matchStr.length % chunkLength !== 0 ||
    matchStr.length > ALL_COURT_IDS.length * chunkLength
  ) {
    return null;
  }

  const matches: CourtMatch[] = [];

  for (let offset = 0; offset < matchStr.length; offset += chunkLength) {
    const courtChar = matchStr[offset];

    if (courtChar === undefined || !/^[1-6]$/.test(courtChar)) {
      return null;
    }

    const courtId = `C${courtChar}` as CourtId;

    if (!isCourtId(courtId) || seenCourtsInRound.has(courtId)) {
      return null;
    }

    seenCourtsInRound.add(courtId);

    const teamAIds: string[] = [];
    const teamBIds: string[] = [];

    for (let j = 0; j < expectedTeamSize; j += 1) {
      const pChar = matchStr[offset + 1 + j];
      const pIdx =
        pChar !== undefined
          ? parseBase36PlayerIndex(pChar, players.length)
          : null;
      const player = pIdx !== null ? players[pIdx] : undefined;

      if (!player || seenInRound.has(player.id)) {
        return null;
      }

      seenInRound.add(player.id);
      teamAIds.push(player.id);
    }

    for (let j = 0; j < expectedTeamSize; j += 1) {
      const pChar = matchStr[offset + 1 + expectedTeamSize + j];
      const pIdx =
        pChar !== undefined
          ? parseBase36PlayerIndex(pChar, players.length)
          : null;
      const player = pIdx !== null ? players[pIdx] : undefined;

      if (!player || seenInRound.has(player.id)) {
        return null;
      }

      seenInRound.add(player.id);
      teamBIds.push(player.id);
    }

    const normalizedA = normalizeTeamIds(teamAIds);
    const normalizedB = normalizeTeamIds(teamBIds);

    if (!normalizedA || !normalizedB) {
      return null;
    }

    matches.push({
      matchId: `r${roundIndex}-${courtId}`,
      courtId,
      teamA: { playerIds: normalizedA },
      teamB: { playerIds: normalizedB },
    });
  }

  return matches;
}

function resolveCompactPlayerRef(
  ref: unknown,
  players: readonly SharedPlayerSnapshot[],
  knownPlayerIds: ReadonlySet<string>,
): string | null {
  if (typeof ref === 'number') {
    if (!Number.isInteger(ref) || ref < 0 || ref >= players.length) {
      return null;
    }

    return players[ref]?.id ?? null;
  }

  if (
    isValidPlayerIdString(ref) &&
    isAllowedRoundPlayerId(ref, knownPlayerIds)
  ) {
    return ref;
  }

  return null;
}

function validateCompactRounds(
  rawRounds: unknown,
  players: readonly SharedPlayerSnapshot[],
  mode: MatchMode,
): Round[] | undefined | null {
  if (rawRounds === undefined) {
    return undefined;
  }

  if (!Array.isArray(rawRounds) || rawRounds.length > MAX_TARGET_ROUNDS) {
    return null;
  }

  const expectedTeamSize = mode === 'doubles' ? 2 : 1;
  const knownPlayerIds = new Set(players.map((player) => player.id));
  const rounds: Round[] = [];

  for (let idx = 0; idx < rawRounds.length; idx += 1) {
    const rawRound: unknown = (rawRounds as unknown[])[idx];
    const seenCourtsInRound = new Set<CourtId>();
    const seenInRound = new Set<string>();

    if (typeof rawRound === 'string') {
      const matches = parseCompactMatchString(
        rawRound,
        idx,
        expectedTeamSize,
        players,
        seenCourtsInRound,
        seenInRound,
      );

      if (!matches) {
        return null;
      }

      const restingPlayerIds = players
        .filter((p) => p.active && !seenInRound.has(p.id))
        .map((p) => p.id);

      if (restingPlayerIds.length > MAX_PLAYERS) {
        return null;
      }

      rounds.push({
        roundIndex: idx,
        matches,
        restingPlayerIds,
      });
      continue;
    }

    if (!Array.isArray(rawRound)) {
      return null;
    }

    if (rawRound.length === 2 && typeof rawRound[0] === 'string') {
      const matches = parseCompactMatchString(
        rawRound[0],
        idx,
        expectedTeamSize,
        players,
        seenCourtsInRound,
        seenInRound,
      );

      if (!matches) {
        return null;
      }

      const rawRest: unknown = rawRound[1];
      const restingPlayerIds: string[] = [];

      if (typeof rawRest === 'string') {
        if (rawRest.length > MAX_PLAYERS) {
          return null;
        }

        for (const ch of rawRest) {
          const pIdx = parseBase36PlayerIndex(ch, players.length);
          const player = pIdx !== null ? players[pIdx] : undefined;

          if (!player || seenInRound.has(player.id)) {
            return null;
          }

          seenInRound.add(player.id);
          restingPlayerIds.push(player.id);
        }
      } else if (Array.isArray(rawRest)) {
        if (rawRest.length > MAX_PLAYERS) {
          return null;
        }

        for (const ref of rawRest) {
          const id = resolveCompactPlayerRef(ref, players, knownPlayerIds);

          if (!id || seenInRound.has(id)) {
            return null;
          }

          seenInRound.add(id);
          restingPlayerIds.push(id);
        }
      } else {
        return null;
      }

      rounds.push({
        roundIndex: idx,
        matches,
        restingPlayerIds,
      });
      continue;
    }

    if (
      (rawRound.length !== 2 && rawRound.length !== 3) ||
      !Array.isArray(rawRound[0]) ||
      !Array.isArray(rawRound[1])
    ) {
      return null;
    }

    if (rawRound.length === 3) {
      const explicitRoundIndex: unknown = rawRound[2];

      if (
        !isFiniteNumber(explicitRoundIndex) ||
        !Number.isInteger(explicitRoundIndex) ||
        explicitRoundIndex !== idx
      ) {
        return null;
      }
    }

    const rawMatches = rawRound[0] as unknown[];
    const rawRest = rawRound[1] as unknown[];

    if (
      rawMatches.length === 0 ||
      rawMatches.length > ALL_COURT_IDS.length ||
      rawRest.length > MAX_PLAYERS
    ) {
      return null;
    }

    const matches: CourtMatch[] = [];

    for (const rawMatch of rawMatches) {
      if (
        !Array.isArray(rawMatch) ||
        (rawMatch.length !== 3 && rawMatch.length !== 4)
      ) {
        return null;
      }

      const rawCourtNum: unknown = rawMatch[0];
      const rawTeamA: unknown = rawMatch[1];
      const rawTeamB: unknown = rawMatch[2];
      const rawMatchId: unknown =
        rawMatch.length === 4 ? rawMatch[3] : undefined;

      if (
        !isFiniteNumber(rawCourtNum) ||
        !Number.isInteger(rawCourtNum) ||
        rawCourtNum < 1 ||
        rawCourtNum > 6 ||
        !Array.isArray(rawTeamA) ||
        !Array.isArray(rawTeamB)
      ) {
        return null;
      }

      const courtId = `C${rawCourtNum}` as CourtId;

      if (!isCourtId(courtId) || seenCourtsInRound.has(courtId)) {
        return null;
      }

      seenCourtsInRound.add(courtId);

      if (
        rawTeamA.length !== expectedTeamSize ||
        rawTeamB.length !== expectedTeamSize
      ) {
        return null;
      }

      const teamAIds: string[] = [];
      const teamBIds: string[] = [];

      for (const ref of rawTeamA) {
        const id = resolveCompactPlayerRef(ref, players, knownPlayerIds);

        if (!id || seenInRound.has(id)) {
          return null;
        }

        seenInRound.add(id);
        teamAIds.push(id);
      }

      for (const ref of rawTeamB) {
        const id = resolveCompactPlayerRef(ref, players, knownPlayerIds);

        if (!id || seenInRound.has(id)) {
          return null;
        }

        seenInRound.add(id);
        teamBIds.push(id);
      }

      const normalizedA = normalizeTeamIds(teamAIds);
      const normalizedB = normalizeTeamIds(teamBIds);

      if (!normalizedA || !normalizedB) {
        return null;
      }

      let matchId = `r${idx}-${courtId}`;

      if (rawMatchId !== undefined) {
        if (
          typeof rawMatchId !== 'string' ||
          rawMatchId.trim().length === 0 ||
          rawMatchId.length > MAX_PLAYER_ID_LENGTH ||
          FORBIDDEN_OBJECT_KEYS.has(rawMatchId)
        ) {
          return null;
        }

        matchId = rawMatchId;
      }

      matches.push({
        matchId,
        courtId,
        teamA: { playerIds: normalizedA },
        teamB: { playerIds: normalizedB },
      });
    }

    const restingPlayerIds: string[] = [];

    for (const ref of rawRest) {
      const id = resolveCompactPlayerRef(ref, players, knownPlayerIds);

      if (!id || seenInRound.has(id)) {
        return null;
      }

      seenInRound.add(id);
      restingPlayerIds.push(id);
    }

    rounds.push({
      roundIndex: idx,
      matches,
      restingPlayerIds,
    });
  }

  return rounds;
}

function validateCompactScores(
  rawScores: unknown,
): Record<string, SharedScoreEntry> | undefined | null {
  if (rawScores === undefined) {
    return undefined;
  }

  if (!isRecord(rawScores) || hasForbiddenObjectKey(rawScores)) {
    return null;
  }

  const entries = Object.entries(rawScores);

  if (entries.length > MAX_SCORE_ENTRIES) {
    return null;
  }

  const scores: Record<string, SharedScoreEntry> = {};

  for (const [matchId, value] of entries) {
    if (!MATCH_ID_PATTERN.test(matchId)) {
      return null;
    }

    if (Array.isArray(value)) {
      if (
        value.length !== 2 ||
        !isFiniteNumber(value[0]) ||
        !isFiniteNumber(value[1])
      ) {
        return null;
      }

      scores[matchId] = {
        a: clampInt(value[0], 0, MAX_SCORE_VALUE),
        b: clampInt(value[1], 0, MAX_SCORE_VALUE),
      };
    } else if (isRecord(value) && !hasForbiddenObjectKey(value)) {
      const rawA = value['a'];
      const rawB = value['b'];

      if (!isFiniteNumber(rawA) || !isFiniteNumber(rawB)) {
        return null;
      }

      scores[matchId] = {
        a: clampInt(rawA, 0, MAX_SCORE_VALUE),
        b: clampInt(rawB, 0, MAX_SCORE_VALUE),
      };
    } else {
      return null;
    }
  }

  return scores;
}

function buildDecodedSnapshot(
  config: SessionConfig,
  players: readonly SharedPlayerSnapshot[],
  currentRoundIndex: number,
  rounds: readonly Round[] | undefined,
  scores: Record<string, SharedScoreEntry> | undefined,
): SharedSessionSnapshot {
  const result: {
    v: 2;
    config: SessionConfig;
    players: readonly SharedPlayerSnapshot[];
    currentRoundIndex: number;
    rounds?: readonly Round[];
    scores?: Record<string, SharedScoreEntry>;
  } = {
    v: SHARE_PAYLOAD_VERSION,
    config,
    players,
    currentRoundIndex,
  };

  if (rounds !== undefined) {
    result.rounds = rounds;
  }

  if (scores !== undefined && Object.keys(scores).length > 0) {
    result.scores = scores;
  }

  return result;
}

/**
 * Decodes either compact (`w: 2`) or legacy (`v: 2`) v2 share payloads,
 * rejecting malformed, duplicate, or prototype-pollution inputs.
 *
 * Never throws; returns `null` when the input is invalid.
 */
export function decodeSessionShare(
  encoded: string,
): SharedSessionSnapshot | null {
  if (typeof encoded !== 'string') {
    return null;
  }

  const bytes = base64UrlToBytes(encoded.trim());

  if (!bytes) {
    return null;
  }

  let parsed: unknown;

  try {
    const json = new TextDecoder('utf-8', { fatal: true }).decode(bytes);
    parsed = JSON.parse(json) as unknown;
  } catch {
    return null;
  }

  if (!isRecord(parsed) || hasForbiddenObjectKey(parsed)) {
    return null;
  }

  // Compact wire format { w: 2, c, p, i, r?, s? }
  if (parsed['w'] === SHARE_PAYLOAD_VERSION) {
    if (parsed['v'] !== undefined) {
      return null;
    }

    const config = validateCompactConfig(parsed['c']);

    if (!config) {
      return null;
    }

    const players = validateCompactPlayers(parsed['p']);

    if (!players) {
      return null;
    }

    if (!isFiniteNumber(parsed['i'])) {
      return null;
    }

    const maxRoundIndex = config.targetRounds > 0 ? config.targetRounds - 1 : 0;
    const currentRoundIndex = clampInt(parsed['i'], 0, maxRoundIndex);

    const rounds = validateCompactRounds(parsed['r'], players, config.mode);

    if (rounds === null) {
      return null;
    }

    const scores = validateCompactScores(parsed['s']);

    if (scores === null) {
      return null;
    }

    return buildDecodedSnapshot(
      config,
      players,
      currentRoundIndex,
      rounds,
      scores,
    );
  }

  // Legacy/raw format { v: 2, config, players, currentRoundIndex, rounds?, scores? }
  if (parsed['v'] === SHARE_PAYLOAD_VERSION) {
    const config = validateConfig(parsed['config']);

    if (!config) {
      return null;
    }

    const players = validatePlayers(parsed['players']);

    if (!players) {
      return null;
    }

    if (!isFiniteNumber(parsed['currentRoundIndex'])) {
      return null;
    }

    const maxRoundIndex = config.targetRounds > 0 ? config.targetRounds - 1 : 0;
    const currentRoundIndex = clampInt(
      parsed['currentRoundIndex'],
      0,
      maxRoundIndex,
    );

    const knownPlayerIds = new Set(players.map((player) => player.id));
    const rounds = validateLegacyRounds(
      parsed['rounds'],
      knownPlayerIds,
      config.mode,
    );

    if (rounds === null) {
      return null;
    }

    const scores = validateScores(parsed['scores']);

    if (scores === null) {
      return null;
    }

    return buildDecodedSnapshot(
      config,
      players,
      currentRoundIndex,
      rounds,
      scores,
    );
  }

  return null;
}
