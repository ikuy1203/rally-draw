import {
  ALL_COURT_IDS,
  type CourtId,
  type CourtMatch,
  type MatchMode,
  MAX_PLAYERS,
  MAX_SCORE_VALUE,
  type Round,
  type SessionConfig,
  type SkillTier,
} from '@/domain';
import { formatDefaultPlayerName } from '../labels';
import {
  clampInt,
  hasForbiddenObjectKey,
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
} from '../playerValidation';
import {
  ALLOWED_WIRE_KEYS,
  base64UrlToBytes,
  COMPACT_PLAYER_TIER_PATTERN,
  MATCH_ID_PATTERN,
  MAX_SCORE_ENTRIES,
  normalizeTeamIds,
  SHARE_WIRE_VERSION,
  type SharedPlayerSnapshot,
  type SharedScoreEntry,
  type SharedSessionSnapshot,
} from './common';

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
