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
import { formatDefaultPlayerName } from '../labels';
import {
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
} from '../playerValidation';
import {
  MATCH_ID_PATTERN,
  MAX_SCORE_ENTRIES,
  normalizeTeamIds,
  type SharedPlayerSnapshot,
  type SharedScoreEntry,
  type SharedSessionSnapshot,
} from './common';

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

interface PreValidatedMatchScore {
  readonly teamAScore: number;
  readonly teamBScore: number;
}

interface PreValidatedRoundMatch {
  readonly courtId: CourtId;
  readonly teamAPlayerIds: readonly string[];
  readonly teamBPlayerIds: readonly string[];
  readonly score?: PreValidatedMatchScore;
}

interface PreValidatedRound {
  readonly matches: readonly PreValidatedRoundMatch[];
  readonly restingPlayerIds: readonly string[];
}

interface PreValidatedRoundsResult {
  readonly rounds: readonly PreValidatedRound[];
  readonly reservedCanonicalIds: ReadonlySet<string>;
}

interface EmbeddedMatchScore extends PreValidatedMatchScore {
  readonly matchId: string;
}

interface NormalizedRoundsResult {
  readonly rounds: Round[];
  readonly embeddedScores: readonly EmbeddedMatchScore[];
}

function collectValidatedRoundPlayerIds(
  rawIds: readonly unknown[],
  keptRawPlayerIds: ReadonlySet<string>,
  truncatedPlayerIds: ReadonlySet<string>,
  seenRawIds: Set<string>,
  reserved: Set<string>,
): string[] | null {
  const collected: string[] = [];

  for (const rawId of rawIds) {
    if (
      typeof rawId !== 'string' ||
      truncatedPlayerIds.has(rawId) ||
      seenRawIds.has(rawId)
    ) {
      return null;
    }

    const isCanonical = isValidPlayerIdString(rawId);

    if (!isCanonical && !keptRawPlayerIds.has(rawId)) {
      return null;
    }

    seenRawIds.add(rawId);

    if (isCanonical) {
      reserved.add(rawId);
    }

    collected.push(rawId);
  }

  return collected;
}

function preValidateRoundsForEncode(
  rawRounds: readonly Round[] | undefined,
  mode: MatchMode,
  targetRounds: number,
  playableCourtCount: number,
  keptRawPlayerIds: ReadonlySet<string>,
  truncatedPlayerIds: ReadonlySet<string>,
): PreValidatedRoundsResult | undefined {
  if (
    !Array.isArray(rawRounds) ||
    rawRounds.length === 0 ||
    rawRounds.length > targetRounds ||
    (playableCourtCount > 0 && rawRounds.length !== targetRounds)
  ) {
    return undefined;
  }

  const expectedTeamSize = mode === 'doubles' ? 2 : 1;
  const reservedCanonicalIds = new Set<string>();
  const rounds: PreValidatedRound[] = [];

  for (const rawRound of rawRounds as readonly unknown[]) {
    if (
      !isRecord(rawRound) ||
      !Array.isArray(rawRound['matches']) ||
      rawRound['matches'].length === 0 ||
      rawRound['matches'].length > ALL_COURT_IDS.length ||
      !Array.isArray(rawRound['restingPlayerIds']) ||
      rawRound['restingPlayerIds'].length > MAX_PLAYERS
    ) {
      return undefined;
    }

    const seenCourts = new Set<CourtId>();
    const seenRawIds = new Set<string>();
    const matches: PreValidatedRoundMatch[] = [];

    for (const rawMatch of rawRound['matches'] as readonly unknown[]) {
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

      const teamAPlayerIds = collectValidatedRoundPlayerIds(
        rawTeamA['playerIds'] as readonly unknown[],
        keptRawPlayerIds,
        truncatedPlayerIds,
        seenRawIds,
        reservedCanonicalIds,
      );

      if (teamAPlayerIds === null) {
        return undefined;
      }

      const teamBPlayerIds = collectValidatedRoundPlayerIds(
        rawTeamB['playerIds'] as readonly unknown[],
        keptRawPlayerIds,
        truncatedPlayerIds,
        seenRawIds,
        reservedCanonicalIds,
      );

      if (teamBPlayerIds === null) {
        return undefined;
      }

      const matchEntry: {
        courtId: CourtId;
        teamAPlayerIds: readonly string[];
        teamBPlayerIds: readonly string[];
        score?: PreValidatedMatchScore;
      } = {
        courtId,
        teamAPlayerIds,
        teamBPlayerIds,
      };
      const rawScore = rawMatch['score'];

      if (
        isRecord(rawScore) &&
        isFiniteNumber(rawScore['teamAScore']) &&
        isFiniteNumber(rawScore['teamBScore'])
      ) {
        matchEntry.score = {
          teamAScore: rawScore['teamAScore'],
          teamBScore: rawScore['teamBScore'],
        };
      }

      matches.push(matchEntry);
    }

    const restingPlayerIds = collectValidatedRoundPlayerIds(
      rawRound['restingPlayerIds'] as readonly unknown[],
      keptRawPlayerIds,
      truncatedPlayerIds,
      seenRawIds,
      reservedCanonicalIds,
    );

    if (restingPlayerIds === null) {
      return undefined;
    }

    rounds.push({ matches, restingPlayerIds });
  }

  return { rounds, reservedCanonicalIds };
}

function remapRoundPlayerIds(
  rawIds: readonly string[],
  idMap: ReadonlyMap<string, string>,
  seenPlayers: Set<string>,
): string[] | null {
  const remapped: string[] = [];

  for (const rawId of rawIds) {
    const mapped = idMap.get(rawId) ?? rawId;

    if (!isValidPlayerIdString(mapped) || seenPlayers.has(mapped)) {
      return null;
    }

    seenPlayers.add(mapped);
    remapped.push(mapped);
  }

  return remapped;
}

function normalizeRoundsForEncode(
  preValidatedRounds: readonly PreValidatedRound[] | undefined,
  idMap: ReadonlyMap<string, string>,
): NormalizedRoundsResult | undefined {
  if (preValidatedRounds === undefined) {
    return undefined;
  }

  const rounds: Round[] = [];
  const embeddedScores: EmbeddedMatchScore[] = [];

  for (const [idx, preRound] of preValidatedRounds.entries()) {
    const seenPlayers = new Set<string>();
    const normalizedMatches: CourtMatch[] = [];

    for (const preMatch of preRound.matches) {
      const remappedA = remapRoundPlayerIds(
        preMatch.teamAPlayerIds,
        idMap,
        seenPlayers,
      );

      if (remappedA === null) {
        return undefined;
      }

      const remappedB = remapRoundPlayerIds(
        preMatch.teamBPlayerIds,
        idMap,
        seenPlayers,
      );

      if (remappedB === null) {
        return undefined;
      }

      const normalizedA = normalizeTeamIds(remappedA);
      const normalizedB = normalizeTeamIds(remappedB);

      if (!normalizedA || !normalizedB) {
        return undefined;
      }

      const canonicalMatchId = `r${idx}-${preMatch.courtId}`;

      if (
        preMatch.score !== undefined &&
        MATCH_ID_PATTERN.test(canonicalMatchId)
      ) {
        embeddedScores.push({
          matchId: canonicalMatchId,
          teamAScore: preMatch.score.teamAScore,
          teamBScore: preMatch.score.teamBScore,
        });
      }

      normalizedMatches.push({
        matchId: canonicalMatchId,
        courtId: preMatch.courtId,
        teamA: { playerIds: normalizedA },
        teamB: { playerIds: normalizedB },
      });
    }

    const remappedRest = remapRoundPlayerIds(
      preRound.restingPlayerIds,
      idMap,
      seenPlayers,
    );

    if (remappedRest === null) {
      return undefined;
    }

    rounds.push({
      roundIndex: idx,
      matches: normalizedMatches,
      restingPlayerIds: remappedRest,
    });
  }

  return { rounds, embeddedScores };
}

export function normalizeSnapshotForEncode(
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
  const preValidatedRounds = preValidateRoundsForEncode(
    snapshot.rounds,
    config.mode,
    targetRounds,
    playableCourtCount,
    keptRawPlayerIds,
    truncatedPlayerIds,
  );
  const reservedFallbackIds = new Set<string>(
    preValidatedRounds?.reservedCanonicalIds,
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
    preValidatedRounds?.rounds,
    idMap,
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
