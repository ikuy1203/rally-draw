import {
  ALL_COURT_IDS,
  type CourtId,
  type MatchMode,
  type Player,
  type SkillTier,
} from '@/domain';

export const MAX_PLAYER_NAME_LENGTH = 64;
export const MAX_PLAYER_NUMBER = 999_999;
export const MIN_TARGET_ROUNDS = 1;
export const MAX_TARGET_ROUNDS = 40;
export const MAX_TIMER_SECONDS = 7_200;
export const MAX_SEED = 2_147_483_647;
export const MAX_GAMES_OFFSET = 100;
const PLAYER_ID_PATTERN = /^p[1-9]\d{0,5}$/;
const FORBIDDEN_OBJECT_KEYS = new Set([
  '__proto__',
  'constructor',
  'prototype',
]);

const VALID_COURT_SET = new Set<string>(ALL_COURT_IDS);

export function clampInt(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, Math.floor(value)));
}

export function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

export function hasForbiddenObjectKey(obj: Record<string, unknown>): boolean {
  for (const key of Object.getOwnPropertyNames(obj)) {
    if (FORBIDDEN_OBJECT_KEYS.has(key)) {
      return true;
    }
  }

  return false;
}

export function isFiniteNumber(value: unknown): value is number {
  return typeof value === 'number' && Number.isFinite(value);
}

export function isMatchMode(value: unknown): value is MatchMode {
  return value === 'doubles' || value === 'singles';
}

export function isSkillTier(value: unknown): value is SkillTier {
  return value === 'A' || value === 'B' || value === 'C';
}

export function isCourtId(value: unknown): value is CourtId {
  return typeof value === 'string' && VALID_COURT_SET.has(value);
}

export function isValidPlayerIdString(value: unknown): value is string {
  return typeof value === 'string' && PLAYER_ID_PATTERN.test(value);
}

function isUnsafeNameCodePoint(code: number): boolean {
  return (
    code <= 0x1f ||
    (code >= 0x7f && code <= 0x9f) ||
    code === 0x061c ||
    code === 0x200e ||
    code === 0x200f ||
    (code >= 0x202a && code <= 0x202e) ||
    (code >= 0x2066 && code <= 0x2069)
  );
}

export function stripUnsafeNameChars(input: string): string {
  let result = '';

  for (const ch of input) {
    const code = ch.codePointAt(0);

    if (code === undefined || isUnsafeNameCodePoint(code)) {
      continue;
    }

    result += ch;
  }

  return result;
}

export function truncatePlayerName(
  input: string,
  maxLength = MAX_PLAYER_NAME_LENGTH,
): string {
  if (maxLength <= 0) {
    return '';
  }

  if (input.length <= maxLength) {
    return input;
  }

  const sliced = input.slice(0, maxLength);
  const lastCode = sliced.charCodeAt(sliced.length - 1);

  if (lastCode >= 0xd800 && lastCode <= 0xdbff) {
    return sliced.slice(0, -1);
  }

  return sliced;
}

export function arraysEqual(
  a: readonly string[],
  b: readonly string[],
): boolean {
  if (a.length !== b.length) {
    return false;
  }

  for (let i = 0; i < a.length; i += 1) {
    if (a[i] !== b[i]) {
      return false;
    }
  }

  return true;
}

export function stripPlayerJoinMetadata(player: Player): Player {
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
