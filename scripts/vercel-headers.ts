import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';

export const GLOBAL_HEADER_SOURCE = '/(.*)';

export const DEFAULT_VERCEL_CONFIG_PATH = path.resolve(
  import.meta.dirname,
  '../vercel.json',
);

export interface VercelHeaderEntry {
  readonly key: string;
  readonly value: string;
}

export interface VercelHeaderRule {
  readonly source: string;
  readonly headers: readonly VercelHeaderEntry[];
}

export interface VercelRewriteRule {
  readonly source: string;
  readonly destination: string;
}

export interface VercelConfig {
  readonly headers?: readonly VercelHeaderRule[];
  readonly rewrites?: readonly VercelRewriteRule[];
}

const CONTROL_CHAR_PATTERN = /[\r\n\0]/;

const FORBIDDEN_OBJECT_KEYS = new Set([
  '__proto__',
  'constructor',
  'prototype',
]);

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

/**
 * Parses `vercel.json` and extracts response headers from the global `"/(.*)"`
 * rule so `vite preview` serves the exact same HTTP security headers locally
 * and in Playwright E2E tests as Vercel serves in production.
 *
 * Throws if the JSON payload is malformed, contains invalid or path-scoped
 * rules that cannot be represented in Vite's flat `preview.headers`, repeats
 * header names (case-insensitively), uses reserved prototype keys, or fails
 * RFC 9110 HTTP header token/value validation.
 */
export function parseVercelPreviewHeaders(
  rawJson: string,
): Record<string, string> {
  let parsed: unknown;

  try {
    parsed = JSON.parse(rawJson);
  } catch (error) {
    const detail = error instanceof Error ? error.message : String(error);

    throw new Error(`Invalid vercel.json JSON: ${detail}`, { cause: error });
  }

  if (!isRecord(parsed)) {
    throw new Error('Expected vercel.json root to be a JSON object.');
  }

  const rules = parsed.headers;

  if (!Array.isArray(rules) || rules.length === 0) {
    throw new Error(
      'Expected vercel.json to define a non-empty "headers" array.',
    );
  }

  const matchingRules: Record<string, unknown>[] = [];

  for (const [ruleIndex, rule] of rules.entries()) {
    if (!isRecord(rule)) {
      throw new Error(
        `Expected header rule at index ${String(ruleIndex)} to be an object.`,
      );
    }

    const { source } = rule;

    if (
      typeof source !== 'string' ||
      source.trim().length === 0 ||
      source !== source.trim()
    ) {
      throw new Error(
        `Expected header rule at index ${String(ruleIndex)} to have a trimmed non-empty string "source".`,
      );
    }

    if ('has' in rule || 'missing' in rule) {
      throw new Error(
        `Conditional header rule ("has"/"missing") at index ${String(ruleIndex)} cannot be represented in flat Vite preview.headers.`,
      );
    }

    if (source !== GLOBAL_HEADER_SOURCE) {
      throw new Error(
        `Unsupported path-specific header rule source "${source}" in vercel.json; expected global rule with source "${GLOBAL_HEADER_SOURCE}".`,
      );
    }

    matchingRules.push(rule);
  }

  if (matchingRules.length > 1) {
    throw new Error(
      `Expected vercel.json "headers" to contain a single rule for source "${GLOBAL_HEADER_SOURCE}".`,
    );
  }

  const globalRule = matchingRules[0];
  const entries = globalRule?.headers;

  if (!Array.isArray(entries) || entries.length === 0) {
    throw new Error(
      `Expected vercel.json header rule "${GLOBAL_HEADER_SOURCE}" to define a non-empty "headers" array.`,
    );
  }

  const seenNormalizedKeys = new Set<string>();
  const resolvedHeaders: Record<string, string> = {};

  for (const [index, entry] of entries.entries()) {
    if (!isRecord(entry)) {
      throw new Error(
        `Expected header entry at index ${String(index)} to be an object.`,
      );
    }

    const { key, value } = entry;

    if (
      typeof key !== 'string' ||
      key.trim().length === 0 ||
      key !== key.trim()
    ) {
      throw new Error(
        `Expected header entry at index ${String(index)} to have a trimmed non-empty string "key".`,
      );
    }

    if (
      typeof value !== 'string' ||
      value.trim().length === 0 ||
      value !== value.trim()
    ) {
      throw new Error(
        `Expected header "${key}" to have a trimmed non-empty string "value".`,
      );
    }

    if (CONTROL_CHAR_PATTERN.test(key) || CONTROL_CHAR_PATTERN.test(value)) {
      throw new Error(
        `Header "${key}" must not contain CR, LF, or NUL control characters.`,
      );
    }

    const normalizedKey = key.toLowerCase();

    if (FORBIDDEN_OBJECT_KEYS.has(normalizedKey)) {
      throw new Error(
        `Header key "${key}" is a reserved JavaScript object property name.`,
      );
    }

    try {
      http.validateHeaderName(key);
    } catch (error) {
      const detail = error instanceof Error ? error.message : String(error);

      throw new Error(`Invalid HTTP header name "${key}": ${detail}`, {
        cause: error,
      });
    }

    try {
      http.validateHeaderValue(key, value);
    } catch (error) {
      const detail = error instanceof Error ? error.message : String(error);

      throw new Error(`Invalid HTTP header value for "${key}": ${detail}`, {
        cause: error,
      });
    }

    if (seenNormalizedKeys.has(normalizedKey)) {
      throw new Error(
        `Duplicate header key "${key}" in vercel.json rule "${GLOBAL_HEADER_SOURCE}".`,
      );
    }

    seenNormalizedKeys.add(normalizedKey);
    Object.defineProperty(resolvedHeaders, key, {
      value,
      enumerable: true,
      writable: true,
      configurable: true,
    });
  }

  return resolvedHeaders;
}

export function loadVercelPreviewHeaders(
  vercelConfigPath: string = DEFAULT_VERCEL_CONFIG_PATH,
): Record<string, string> {
  const rawJson = fs.readFileSync(vercelConfigPath, 'utf8');

  return parseVercelPreviewHeaders(rawJson);
}
