import type { Round, SessionConfig, SkillTier } from '@/domain';
import { isValidPlayerIdString } from '../playerValidation';

export const SHARE_WIRE_VERSION = 1 as const;
export const MAX_SHARE_ENCODED_LENGTH = 16_384;
export const ALLOWED_WIRE_KEYS = new Set(['w', 'c', 'p', 'i', 'r', 's']);
export const MAX_SCORE_ENTRIES = 240;
export const MATCH_ID_PATTERN = /^r\d{1,3}-C[1-6]$/;
const BASE64URL_PATTERN = /^[A-Za-z0-9_-]+$/;
export const COMPACT_PLAYER_TIER_PATTERN = /^([1-9]\d{0,5})([AC])$/;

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

/**
 * Portable session snapshot encoded into `#share=` URLs.
 *
 * Intentionally excludes device-local UI and runtime fields (`timerEnabled`,
 * `highlightedPlayerId`, `timerRunning`, `timerRemainingSeconds`) so opening a
 * shared link does not force the countdown bar on viewers' devices while still
 * propagating the session's configured `config.timerSeconds`.
 */
export interface SharedSessionSnapshot {
  readonly config: SessionConfig;
  readonly players: readonly SharedPlayerSnapshot[];
  readonly currentRoundIndex: number;
  readonly rounds?: readonly Round[];
  readonly scores?: Record<string, SharedScoreEntry>;
}

export function bytesToBase64Url(bytes: Uint8Array): string {
  let binary = '';

  for (const byte of bytes) {
    binary += String.fromCharCode(byte);
  }

  return btoa(binary)
    .replace(/\+/g, '-')
    .replace(/\//g, '_')
    .replace(/=+$/, '');
}

export function base64UrlToBytes(encoded: string): Uint8Array | null {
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

export function normalizeTeamIds(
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
