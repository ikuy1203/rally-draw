import type { CourtId, MatchMode } from './types';

export const ALL_COURT_IDS: readonly CourtId[] = [
  'C1',
  'C2',
  'C3',
  'C4',
  'C5',
  'C6',
];

export const MIN_PLAYERS_BY_MODE: Record<MatchMode, number> = {
  doubles: 4,
  singles: 2,
};

export const MAX_PLAYERS = 24;

export const MAX_SCORE_VALUE = 999;

export function playersPerCourt(mode: MatchMode): number {
  return mode === 'doubles' ? 4 : 2;
}

export function sortCourtIds(courtIds: readonly CourtId[]): CourtId[] {
  const unique = new Set(courtIds);

  return ALL_COURT_IDS.filter((courtId) => unique.has(courtId));
}

export function getMaxPlayableCourts(
  activeCount: number,
  mode: MatchMode,
): number {
  const safeActive = Number.isFinite(activeCount)
    ? Math.max(0, Math.floor(activeCount))
    : 0;

  return Math.min(
    ALL_COURT_IDS.length,
    Math.floor(safeActive / playersPerCourt(mode)),
  );
}

export function getEffectiveCourts(
  courtIds: readonly CourtId[],
  activeCount: number,
  mode: MatchMode,
): CourtId[] {
  const maxCourts = getMaxPlayableCourts(activeCount, mode);

  if (maxCourts <= 0) {
    return [];
  }

  return sortCourtIds(courtIds).slice(0, maxCourts);
}

export function clampRound(roundIndex: number, totalRounds: number): number {
  if (!Number.isFinite(totalRounds) || totalRounds <= 0) {
    return 0;
  }

  const maxIndex = Math.floor(totalRounds) - 1;

  if (!Number.isFinite(roundIndex)) {
    return 0;
  }

  return Math.min(Math.max(0, Math.floor(roundIndex)), maxIndex);
}

export function getDefaultTargetRounds(
  activeCount: number,
  courtCount: number,
  mode: MatchMode,
): number {
  const safeActive = Number.isFinite(activeCount)
    ? Math.max(0, Math.floor(activeCount))
    : 0;
  const safeCourts = Number.isFinite(courtCount)
    ? Math.max(0, Math.min(ALL_COURT_IDS.length, Math.floor(courtCount)))
    : 0;
  const playableCourts = Math.min(
    safeCourts,
    getMaxPlayableCourts(safeActive, mode),
  );

  if (safeActive < playersPerCourt(mode) || playableCourts <= 0) {
    return 0;
  }

  if (safeActive === 4 && mode === 'doubles' && playableCourts >= 1) {
    return 3;
  }

  const perRoundTeamsPerCourt = mode === 'doubles' ? 2 : 1;
  const estimated =
    Math.ceil(
      (safeActive * 3) / Math.max(1, playableCourts * perRoundTeamsPerCourt),
    ) * 2;

  return Math.max(6, Math.min(20, estimated));
}

export function getExpectedMaxConsecutiveSitOuts(
  activeCount: number,
  playableCourts: number,
  mode: MatchMode,
): number {
  const safeActive = Number.isFinite(activeCount)
    ? Math.max(0, Math.floor(activeCount))
    : 0;
  const safeCourts = Number.isFinite(playableCourts)
    ? Math.max(0, Math.min(ALL_COURT_IDS.length, Math.floor(playableCourts)))
    : 0;
  const effectivePlayable = Math.min(
    safeCourts,
    getMaxPlayableCourts(safeActive, mode),
  );
  const slots = effectivePlayable * playersPerCourt(mode);

  if (slots <= 0 || safeActive <= slots) {
    return 0;
  }

  return Math.floor(safeActive / slots);
}
