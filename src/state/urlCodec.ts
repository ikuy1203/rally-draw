import {
  ALL_COURT_IDS,
  type CourtId,
  type CourtMatch,
  getEffectiveCourts,
  type MatchMode,
  MAX_PLAYERS,
  MAX_SCORE_VALUE,
  type Round,
  type SessionConfig,
  type SkillTier,
} from '@/domain';
import { formatDefaultPlayerName, isDefaultPlayerName } from './labels';
import {
  arraysEqual,
  clampInt,
  hasForbiddenObjectKey,
  isCourtId,
  isFiniteNumber,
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
} from './playerValidation';

export const SHARE_WIRE_VERSION = 1 as const;
export const MAX_SHARE_ENCODED_LENGTH = 16_384;
const ALLOWED_WIRE_KEYS = new Set(['w', 'c', 'p', 'i', 'r', 's']);
const MAX_SCORE_ENTRIES = 240;
const MATCH_ID_PATTERN = /^r\d{1,3}-C[1-6]$/;
const BASE64URL_PATTERN = /^[A-Za-z0-9_-]+$/;
const COMPACT_PLAYER_TIER_PATTERN = /^([1-9]\d{0,5})([AC])$/;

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
      if (
        match.score &&
        MATCH_ID_PATTERN.test(match.matchId) &&
        Number.isFinite(match.score.teamAScore) &&
        Number.isFinite(match.score.teamBScore)
      ) {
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

interface NormalizedRoundsResult {
  readonly rounds: Round[];
  readonly embeddedScores: readonly {
    readonly matchId: string;
    readonly teamAScore: number;
    readonly teamBScore: number;
  }[];
}

function validateAndCollectRoundPlayerId(
  rawId: unknown,
  keptRawPlayerIds: ReadonlySet<string>,
  truncatedPlayerIds: ReadonlySet<string>,
  seenRawIds: Set<string>,
  reserved: Set<string>,
): boolean {
  if (
    typeof rawId !== 'string' ||
    truncatedPlayerIds.has(rawId) ||
    seenRawIds.has(rawId)
  ) {
    return false;
  }

  const isCanonical = isValidPlayerIdString(rawId);

  if (!isCanonical && !keptRawPlayerIds.has(rawId)) {
    return false;
  }

  seenRawIds.add(rawId);

  if (isCanonical) {
    reserved.add(rawId);
  }

  return true;
}

function collectCanonicalRoundPlayerIds(
  rawRounds: readonly Round[] | undefined,
  mode: MatchMode,
  targetRounds: number,
  playableCourtCount: number,
  keptRawPlayerIds: ReadonlySet<string>,
  truncatedPlayerIds: ReadonlySet<string>,
): Set<string> {
  const reserved = new Set<string>();

  if (
    !Array.isArray(rawRounds) ||
    rawRounds.length === 0 ||
    rawRounds.length > targetRounds ||
    (playableCourtCount > 0 && rawRounds.length !== targetRounds)
  ) {
    return reserved;
  }

  const expectedTeamSize = mode === 'doubles' ? 2 : 1;

  for (const rawRound of rawRounds as readonly unknown[]) {
    if (
      !isRecord(rawRound) ||
      !Array.isArray(rawRound['matches']) ||
      rawRound['matches'].length === 0 ||
      rawRound['matches'].length > ALL_COURT_IDS.length ||
      !Array.isArray(rawRound['restingPlayerIds']) ||
      rawRound['restingPlayerIds'].length > MAX_PLAYERS
    ) {
      return new Set<string>();
    }

    const seenCourts = new Set<CourtId>();
    const seenRawIds = new Set<string>();

    for (const rawMatch of rawRound['matches'] as readonly unknown[]) {
      if (!isRecord(rawMatch)) {
        return new Set<string>();
      }

      const courtId = rawMatch['courtId'];

      if (!isCourtId(courtId) || seenCourts.has(courtId)) {
        return new Set<string>();
      }

      seenCourts.add(courtId);

      const rawTeamA = rawMatch['teamA'];
      const rawTeamB = rawMatch['teamB'];

      if (
        !isRecord(rawTeamA) ||
        !Array.isArray(rawTeamA['playerIds']) ||
        rawTeamA['playerIds'].length !== expectedTeamSize ||
        !isRecord(rawTeamB) ||
        !Array.isArray(rawTeamB['playerIds']) ||
        rawTeamB['playerIds'].length !== expectedTeamSize
      ) {
        return new Set<string>();
      }

      for (const rawId of rawTeamA['playerIds'] as readonly unknown[]) {
        if (
          !validateAndCollectRoundPlayerId(
            rawId,
            keptRawPlayerIds,
            truncatedPlayerIds,
            seenRawIds,
            reserved,
          )
        ) {
          return new Set<string>();
        }
      }

      for (const rawId of rawTeamB['playerIds'] as readonly unknown[]) {
        if (
          !validateAndCollectRoundPlayerId(
            rawId,
            keptRawPlayerIds,
            truncatedPlayerIds,
            seenRawIds,
            reserved,
          )
        ) {
          return new Set<string>();
        }
      }
    }

    for (const rawId of rawRound['restingPlayerIds'] as readonly unknown[]) {
      if (
        !validateAndCollectRoundPlayerId(
          rawId,
          keptRawPlayerIds,
          truncatedPlayerIds,
          seenRawIds,
          reserved,
        )
      ) {
        return new Set<string>();
      }
    }
  }

  return reserved;
}

function remapRoundPlayerId(
  rawId: unknown,
  idMap: ReadonlyMap<string, string>,
  truncatedPlayerIds: ReadonlySet<string>,
  seenPlayers: Set<string>,
): string | null {
  if (typeof rawId !== 'string' || truncatedPlayerIds.has(rawId)) {
    return null;
  }

  const mapped = idMap.get(rawId) ?? rawId;

  if (!isValidPlayerIdString(mapped) || seenPlayers.has(mapped)) {
    return null;
  }

  seenPlayers.add(mapped);

  return mapped;
}

function normalizeRoundsForEncode(
  rawRounds: readonly Round[] | undefined,
  idMap: ReadonlyMap<string, string>,
  truncatedPlayerIds: ReadonlySet<string>,
  config: SessionConfig,
  playableCourtCount: number,
): NormalizedRoundsResult | undefined {
  if (rawRounds === undefined) {
    return undefined;
  }

  if (
    !Array.isArray(rawRounds) ||
    rawRounds.length === 0 ||
    rawRounds.length > config.targetRounds
  ) {
    return undefined;
  }

  if (playableCourtCount > 0 && rawRounds.length !== config.targetRounds) {
    return undefined;
  }

  const expectedTeamSize = config.mode === 'doubles' ? 2 : 1;
  const rounds: Round[] = [];
  const embeddedScores: {
    readonly matchId: string;
    readonly teamAScore: number;
    readonly teamBScore: number;
  }[] = [];

  for (let idx = 0; idx < rawRounds.length; idx += 1) {
    const round: unknown = rawRounds[idx];

    if (
      !isRecord(round) ||
      !Array.isArray(round['matches']) ||
      round['matches'].length === 0 ||
      round['matches'].length > ALL_COURT_IDS.length ||
      !Array.isArray(round['restingPlayerIds']) ||
      round['restingPlayerIds'].length > MAX_PLAYERS
    ) {
      return undefined;
    }

    const seenCourts = new Set<CourtId>();
    const seenPlayers = new Set<string>();
    const normalizedMatches: CourtMatch[] = [];

    for (const rawMatch of round['matches'] as unknown[]) {
      if (!isRecord(rawMatch)) {
        return undefined;
      }

      const courtId = rawMatch['courtId'];

      if (!isCourtId(courtId) || seenCourts.has(courtId)) {
        return undefined;
      }

      seenCourts.add(courtId);

      const rawTeamA = rawMatch['teamA'];
      const rawTeamB = rawMatch['teamB'];

      if (
        !isRecord(rawTeamA) ||
        !Array.isArray(rawTeamA['playerIds']) ||
        rawTeamA['playerIds'].length !== expectedTeamSize ||
        !isRecord(rawTeamB) ||
        !Array.isArray(rawTeamB['playerIds']) ||
        rawTeamB['playerIds'].length !== expectedTeamSize
      ) {
        return undefined;
      }

      const remappedA: string[] = [];

      for (const rawId of rawTeamA['playerIds'] as unknown[]) {
        const mapped = remapRoundPlayerId(
          rawId,
          idMap,
          truncatedPlayerIds,
          seenPlayers,
        );

        if (mapped === null) {
          return undefined;
        }

        remappedA.push(mapped);
      }

      const remappedB: string[] = [];

      for (const rawId of rawTeamB['playerIds'] as unknown[]) {
        const mapped = remapRoundPlayerId(
          rawId,
          idMap,
          truncatedPlayerIds,
          seenPlayers,
        );

        if (mapped === null) {
          return undefined;
        }

        remappedB.push(mapped);
      }

      const normalizedA = normalizeTeamIds(remappedA);
      const normalizedB = normalizeTeamIds(remappedB);

      if (!normalizedA || !normalizedB) {
        return undefined;
      }

      const canonicalMatchId = `r${idx}-${courtId}`;
      const rawScore = rawMatch['score'];

      if (
        isRecord(rawScore) &&
        MATCH_ID_PATTERN.test(canonicalMatchId) &&
        isFiniteNumber(rawScore['teamAScore']) &&
        isFiniteNumber(rawScore['teamBScore'])
      ) {
        embeddedScores.push({
          matchId: canonicalMatchId,
          teamAScore: rawScore['teamAScore'],
          teamBScore: rawScore['teamBScore'],
        });
      }

      normalizedMatches.push({
        matchId: canonicalMatchId,
        courtId,
        teamA: { playerIds: normalizedA },
        teamB: { playerIds: normalizedB },
      });
    }

    const remappedRest: string[] = [];

    for (const rawId of round['restingPlayerIds'] as unknown[]) {
      const mapped = remapRoundPlayerId(
        rawId,
        idMap,
        truncatedPlayerIds,
        seenPlayers,
      );

      if (mapped === null) {
        return undefined;
      }

      remappedRest.push(mapped);
    }

    rounds.push({
      roundIndex: idx,
      matches: normalizedMatches,
      restingPlayerIds: remappedRest,
    });
  }

  return { rounds, embeddedScores };
}

function normalizeSnapshotForEncode(
  snapshot: SharedSessionSnapshot,
): SharedSessionSnapshot {
  const targetRounds = clampInt(
    Number.isFinite(snapshot.config.targetRounds)
      ? snapshot.config.targetRounds
      : MIN_TARGET_ROUNDS,
    MIN_TARGET_ROUNDS,
    MAX_TARGET_ROUNDS,
  );
  const mode: MatchMode =
    snapshot.config.mode === 'singles' ? 'singles' : 'doubles';
  const config: SessionConfig = {
    mode,
    courtIds: ALL_COURT_IDS.slice(
      0,
      clampInt(
        Array.isArray(snapshot.config.courtIds)
          ? snapshot.config.courtIds.length
          : 1,
        1,
        ALL_COURT_IDS.length,
      ),
    ),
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

  const seenNumbers = new Set<number>();
  const seenIds = new Set<string>();
  const idMap = new Map<string, string>();
  const allRawPlayers: readonly Record<string, unknown>[] = Array.isArray(
    snapshot.players,
  )
    ? (snapshot.players as readonly unknown[]).filter(isRecord)
    : [];
  const rawPlayersList = allRawPlayers.slice(0, MAX_PLAYERS);
  const truncatedPlayerIds = new Set<string>();

  for (const item of allRawPlayers.slice(MAX_PLAYERS)) {
    if (typeof item['id'] === 'string' && item['id'].length > 0) {
      truncatedPlayerIds.add(item['id']);
    }
  }

  let activeCount = 0;
  const keptRawPlayerIds = new Set<string>();

  for (const player of rawPlayersList) {
    if (player['active']) {
      activeCount += 1;
    }

    if (typeof player['id'] === 'string' && player['id'].length > 0) {
      keptRawPlayerIds.add(player['id']);
    }
  }

  const playableCourtCount = getEffectiveCourts(
    config.courtIds,
    activeCount,
    config.mode,
  ).length;
  const reservedFallbackIds = collectCanonicalRoundPlayerIds(
    snapshot.rounds,
    config.mode,
    targetRounds,
    playableCourtCount,
    keptRawPlayerIds,
    truncatedPlayerIds,
  );

  for (const player of rawPlayersList) {
    if (isValidPlayerIdString(player['id'])) {
      reservedFallbackIds.add(player['id']);
    }
  }

  const players: SharedPlayerSnapshot[] = rawPlayersList.map((player) => {
    const rawNumber = player['number'];
    let number = clampInt(
      isFiniteNumber(rawNumber) ? rawNumber : 1,
      1,
      MAX_PLAYER_NUMBER,
    );

    while (seenNumbers.has(number)) {
      number = number >= MAX_PLAYER_NUMBER ? 1 : number + 1;
    }

    seenNumbers.add(number);

    const rawId = player['id'];
    let canonicalId: string;

    if (isValidPlayerIdString(rawId) && !seenIds.has(rawId)) {
      canonicalId = rawId;
    } else {
      let seq = number;

      while (seenIds.has(`p${seq}`) || reservedFallbackIds.has(`p${seq}`)) {
        seq = seq >= MAX_PLAYER_NUMBER ? 1 : seq + 1;
      }

      canonicalId = `p${seq}`;
    }

    seenIds.add(canonicalId);

    if (typeof rawId === 'string' && rawId.length > 0 && !idMap.has(rawId)) {
      idMap.set(rawId, canonicalId);
    }

    const rawName = typeof player['name'] === 'string' ? player['name'] : '';
    const compact: {
      id: string;
      number: number;
      name: string;
      tier?: SkillTier;
      active: boolean;
      joinedAtRound?: number;
      gamesOffset?: number;
    } = {
      id: canonicalId,
      number,
      name:
        truncatePlayerName(stripUnsafeNameChars(rawName).trim()) ||
        formatDefaultPlayerName(number),
      active: Boolean(player['active']),
    };

    const rawTier = player['tier'];

    if (isSkillTier(rawTier)) {
      compact.tier = rawTier;
    }

    const rawJoinedAtRound = player['joinedAtRound'];

    if (isFiniteNumber(rawJoinedAtRound)) {
      compact.joinedAtRound = clampInt(rawJoinedAtRound, 0, targetRounds);
    }

    const rawGamesOffset = player['gamesOffset'];

    if (isFiniteNumber(rawGamesOffset)) {
      compact.gamesOffset = clampInt(rawGamesOffset, 0, MAX_GAMES_OFFSET);
    }

    return compact;
  });

  const normalizedRoundsResult = normalizeRoundsForEncode(
    snapshot.rounds,
    idMap,
    truncatedPlayerIds,
    config,
    playableCourtCount,
  );
  const hasValidRounds = normalizedRoundsResult !== undefined;
  const droppedExplicitRounds =
    snapshot.rounds !== undefined && !hasValidRounds;
  const finalPlayers = hasValidRounds
    ? players
    : players.map(stripPlayerJoinMetadata);

  const normalizedScores: Record<string, SharedScoreEntry> = {};
  let scoreCount = 0;
  const setNormalizedScore = (matchId: string, a: number, b: number): void => {
    const hasExisting = Object.prototype.hasOwnProperty.call(
      normalizedScores,
      matchId,
    );

    if (!hasExisting && scoreCount >= MAX_SCORE_ENTRIES) {
      return;
    }

    if (!hasExisting) {
      scoreCount += 1;
    }

    normalizedScores[matchId] = {
      a: clampInt(a, 0, MAX_SCORE_VALUE),
      b: clampInt(b, 0, MAX_SCORE_VALUE),
    };
  };

  if (normalizedRoundsResult !== undefined) {
    for (const entry of normalizedRoundsResult.embeddedScores) {
      setNormalizedScore(entry.matchId, entry.teamAScore, entry.teamBScore);
    }
  }

  if (
    !droppedExplicitRounds &&
    isRecord(snapshot.scores) &&
    !hasForbiddenObjectKey(snapshot.scores)
  ) {
    for (const [matchId, entry] of Object.entries(snapshot.scores)) {
      if (
        MATCH_ID_PATTERN.test(matchId) &&
        isRecord(entry) &&
        Number.isFinite(entry['a']) &&
        Number.isFinite(entry['b'])
      ) {
        setNormalizedScore(matchId, entry['a'], entry['b']);
      }
    }
  }

  const maxRoundIndex = targetRounds - 1;
  const currentRoundIndex = droppedExplicitRounds
    ? 0
    : clampInt(
        Number.isFinite(snapshot.currentRoundIndex)
          ? snapshot.currentRoundIndex
          : 0,
        0,
        maxRoundIndex,
      );

  const result: {
    config: SessionConfig;
    players: readonly SharedPlayerSnapshot[];
    currentRoundIndex: number;
    rounds?: readonly Round[];
    scores?: Record<string, SharedScoreEntry>;
  } = {
    config,
    players: finalPlayers,
    currentRoundIndex,
  };

  if (normalizedRoundsResult !== undefined) {
    result.rounds = normalizedRoundsResult.rounds;
  }

  if (scoreCount > 0) {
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

type CompactMatchTuple = readonly [
  number,
  readonly (number | string)[],
  readonly (number | string)[],
];

type CompactRoundEntry =
  | string
  | readonly [string, string | readonly (number | string)[]]
  | readonly [readonly CompactMatchTuple[], readonly (number | string)[]];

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

  return rounds.map((round) => {
    const playingSet = new Set<string>();
    let canUseCompactMatchString = true;

    for (const match of round.matches) {
      if (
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

    const encodedMatches: CompactMatchTuple[] = round.matches.map((match) => [
      Number(match.courtId.slice(1)),
      match.teamA.playerIds.map((id) => playerIndexById.get(id) ?? id),
      match.teamB.playerIds.map((id) => playerIndexById.get(id) ?? id),
    ]);
    const encodedRest = round.restingPlayerIds.map(
      (id) => playerIndexById.get(id) ?? id,
    );

    return [encodedMatches, encodedRest];
  });
}

/**
 * Normalizes and clamps snapshot fields into the compact base64url wire
 * format (`w: 1`).
 *
 * - Ignores non-record `players` entries, truncates beyond `MAX_PLAYERS`, and
 *   strips `joinedAtRound`/`gamesOffset` whenever valid non-empty `rounds` are
 *   absent.
 * - Drops explicit invalid, incomplete (when playable courts > 0), empty, or
 *   truncated-player-referencing `rounds` together with top-level `scores`,
 *   resetting `currentRoundIndex` to `0`.
 * - Seed-only snapshots (`rounds: undefined`) preserve `scores` and
 *   `currentRoundIndex`.
 *
 * Throws an `Error` if the encoded string exceeds `MAX_SHARE_ENCODED_LENGTH`.
 */
export function encodeSessionShare(snapshot: SharedSessionSnapshot): string {
  const normalized = normalizeSnapshotForEncode(snapshot);
  const wire: Record<string, unknown> = {
    w: SHARE_WIRE_VERSION,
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

  if (
    !Array.isArray(rawCourtNumbers) ||
    rawCourtNumbers.length === 0 ||
    rawCourtNumbers.length > ALL_COURT_IDS.length
  ) {
    return null;
  }

  for (let idx = 0; idx < rawCourtNumbers.length; idx += 1) {
    if (rawCourtNumbers[idx] !== idx + 1) {
      return null;
    }
  }

  if (
    !isFiniteNumber(rawTargetRounds) ||
    !isFiniteNumber(rawTimerSeconds) ||
    (rawBalanceBit !== 0 && rawBalanceBit !== 1) ||
    !isFiniteNumber(rawSeed)
  ) {
    return null;
  }

  return {
    mode: rawModeBit === 1 ? 'singles' : 'doubles',
    courtIds: ALL_COURT_IDS.slice(0, rawCourtNumbers.length),
    targetRounds: clampInt(
      rawTargetRounds,
      MIN_TARGET_ROUNDS,
      MAX_TARGET_ROUNDS,
    ),
    timerSeconds: clampInt(rawTimerSeconds, 0, MAX_TIMER_SECONDS),
    balanceTiers: rawBalanceBit === 1,
    seed: clampInt(rawSeed, 0, MAX_SEED),
  };
}

function validateCompactPlayers(
  rawPlayers: unknown,
  maxJoinedAtRound: number,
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

      if (
        (tier !== 'A' && tier !== 'C') ||
        num < 1 ||
        num > MAX_PLAYER_NUMBER
      ) {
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
      if (item.length < 5 || item.length > 7) {
        return null;
      }

      const rawId: unknown = item[0];
      const rawNumber: unknown = item[1];
      const rawName: unknown = item[2];
      const rawTier: unknown = item[3];
      const rawActive: unknown = item[4];
      const rawJoinedAt: unknown = item.length >= 6 ? item[5] : null;
      const rawGamesOffset: unknown = item.length >= 7 ? item[6] : null;

      if (
        typeof rawId !== 'string' ||
        typeof rawNumber !== 'number' ||
        !Number.isInteger(rawNumber) ||
        rawNumber < 1 ||
        rawNumber > MAX_PLAYER_NUMBER
      ) {
        return null;
      }

      const num = rawNumber;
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
          : truncatePlayerName(stripUnsafeNameChars(rawName).trim());

      if (name.length === 0) {
        return null;
      }

      if (rawTier !== '' && !isSkillTier(rawTier)) {
        return null;
      }

      if (rawActive !== 0 && rawActive !== 1) {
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
        active: rawActive === 1,
      };

      if (rawTier !== '') {
        built.tier = rawTier;
      }

      if (rawJoinedAt !== null && rawJoinedAt !== undefined) {
        built.joinedAtRound = clampInt(rawJoinedAt, 0, maxJoinedAtRound);
      }

      if (rawGamesOffset !== null && rawGamesOffset !== undefined) {
        built.gamesOffset = clampInt(rawGamesOffset, 0, MAX_GAMES_OFFSET);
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

    const courtId = ALL_COURT_IDS[Number(courtChar) - 1];

    if (!courtId || seenCourtsInRound.has(courtId)) {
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
): string | null {
  if (typeof ref === 'number') {
    if (!Number.isInteger(ref) || ref < 0 || ref >= players.length) {
      return null;
    }

    return players[ref]?.id ?? null;
  }

  if (isValidPlayerIdString(ref)) {
    return ref;
  }

  return null;
}

function validateCompactRounds(
  rawRounds: unknown,
  players: readonly SharedPlayerSnapshot[],
  mode: MatchMode,
  targetRounds: number,
): Round[] | undefined | null {
  if (rawRounds === undefined) {
    return undefined;
  }

  if (
    !Array.isArray(rawRounds) ||
    rawRounds.length === 0 ||
    rawRounds.length > targetRounds
  ) {
    return null;
  }

  const expectedTeamSize = mode === 'doubles' ? 2 : 1;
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
          const id = resolveCompactPlayerRef(ref, players);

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
      rawRound.length !== 2 ||
      !Array.isArray(rawRound[0]) ||
      !Array.isArray(rawRound[1])
    ) {
      return null;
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
      if (!Array.isArray(rawMatch) || rawMatch.length !== 3) {
        return null;
      }

      const rawCourtNum: unknown = rawMatch[0];
      const rawTeamA: unknown = rawMatch[1];
      const rawTeamB: unknown = rawMatch[2];

      if (
        typeof rawCourtNum !== 'number' ||
        !Number.isInteger(rawCourtNum) ||
        rawCourtNum < 1 ||
        rawCourtNum > ALL_COURT_IDS.length ||
        !Array.isArray(rawTeamA) ||
        !Array.isArray(rawTeamB)
      ) {
        return null;
      }

      const courtId = ALL_COURT_IDS[rawCourtNum - 1];

      if (!courtId || seenCourtsInRound.has(courtId)) {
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
        const id = resolveCompactPlayerRef(ref, players);

        if (!id || seenInRound.has(id)) {
          return null;
        }

        seenInRound.add(id);
        teamAIds.push(id);
      }

      for (const ref of rawTeamB) {
        const id = resolveCompactPlayerRef(ref, players);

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

      matches.push({
        matchId: `r${idx}-${courtId}`,
        courtId,
        teamA: { playerIds: normalizedA },
        teamB: { playerIds: normalizedB },
      });
    }

    const restingPlayerIds: string[] = [];

    for (const ref of rawRest) {
      const id = resolveCompactPlayerRef(ref, players);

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
    if (
      !MATCH_ID_PATTERN.test(matchId) ||
      !Array.isArray(value) ||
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
    config: SessionConfig;
    players: readonly SharedPlayerSnapshot[];
    currentRoundIndex: number;
    rounds?: readonly Round[];
    scores?: Record<string, SharedScoreEntry>;
  } = {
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
 * Decodes compact (`w: 1`) share payloads, rejecting malformed, duplicate, or
 * prototype-pollution inputs.
 *
 * - Rejects empty wire `r: []` as `null`.
 * - Strips `joinedAtRound`/`gamesOffset` when `r` is omitted.
 * - Intentionally accepts `1 <= r.length <= targetRounds` so
 *   `importSharedSession` can fall back cleanly to schedule regeneration on
 *   incomplete `r` while still allowing 0-playable-court locked rounds.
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

  if (
    parsed['w'] !== SHARE_WIRE_VERSION ||
    Object.keys(parsed).some((key) => !ALLOWED_WIRE_KEYS.has(key))
  ) {
    return null;
  }

  const config = validateCompactConfig(parsed['c']);

  if (!config) {
    return null;
  }

  const players = validateCompactPlayers(parsed['p'], config.targetRounds);

  if (!players) {
    return null;
  }

  if (!isFiniteNumber(parsed['i'])) {
    return null;
  }

  const maxRoundIndex = config.targetRounds - 1;
  const currentRoundIndex = clampInt(parsed['i'], 0, maxRoundIndex);

  const rounds = validateCompactRounds(
    parsed['r'],
    players,
    config.mode,
    config.targetRounds,
  );

  if (rounds === null) {
    return null;
  }

  const scores = validateCompactScores(parsed['s']);

  if (scores === null) {
    return null;
  }

  const normalizedPlayers =
    rounds === undefined ? players.map(stripPlayerJoinMetadata) : players;

  return buildDecodedSnapshot(
    config,
    normalizedPlayers,
    currentRoundIndex,
    rounds,
    scores,
  );
}
