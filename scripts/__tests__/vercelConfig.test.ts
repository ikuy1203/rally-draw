// @vitest-environment node

import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { describe, expect, it } from 'vitest';
import {
  DEFAULT_VERCEL_CONFIG_PATH,
  GLOBAL_HEADER_SOURCE,
  loadVercelPreviewHeaders,
  parseVercelPreviewHeaders,
  type VercelConfig,
} from '../vercel-headers';

const REPO_ROOT = path.resolve(import.meta.dirname, '../..');

// Privacy Sandbox and legacy tokens dropped by Chromium 152-159 that emit
// "Error with Permissions-Policy header: Unrecognized feature" warnings.
const DEPRECATED_PERMISSIONS_POLICY_FEATURES = [
  'attribution-reporting',
  'browsing-topics',
  'interest-cohort',
  'join-ad-interest-group',
  'private-aggregation',
  'record-ad-auction-events',
  'run-ad-auction',
  'shared-storage',
  'shared-storage-select-url',
] as const;

interface EvaluatedViteHeaders {
  readonly previewHeaders: Record<string, string> | null;
  readonly serverHeaders: Record<string, string> | null;
}

function isEvaluatedViteHeaders(value: unknown): value is EvaluatedViteHeaders {
  return (
    typeof value === 'object' &&
    value !== null &&
    'previewHeaders' in value &&
    'serverHeaders' in value
  );
}

function parseCspDirectives(csp: string): Map<string, string[]> {
  const segments = csp
    .split(';')
    .map((segment) => segment.trim())
    .filter((segment) => segment.length > 0);
  const directives = new Map<string, string[]>();

  for (const segment of segments) {
    const tokens = segment.split(/\s+/);
    const name = tokens[0];

    if (!name) {
      throw new Error(`Encountered empty CSP directive segment in "${csp}"`);
    }

    if (directives.has(name)) {
      throw new Error(`Duplicate CSP directive "${name}" in "${csp}"`);
    }

    directives.set(name, tokens.slice(1));
  }

  return directives;
}

function parsePermissionsPolicy(policy: string): Map<string, string> {
  const entries = policy
    .split(',')
    .map((entry) => entry.trim())
    .filter((entry) => entry.length > 0);
  const features = new Map<string, string>();

  for (const entry of entries) {
    const separatorIndex = entry.indexOf('=');

    if (separatorIndex <= 0) {
      throw new Error(`Malformed Permissions-Policy entry "${entry}"`);
    }

    const name = entry.slice(0, separatorIndex).trim();
    const allowlist = entry.slice(separatorIndex + 1).trim();

    if (features.has(name)) {
      throw new Error(`Duplicate Permissions-Policy feature "${name}"`);
    }

    features.set(name, allowlist);
  }

  return features;
}

function evaluateViteConfigHeaders(): EvaluatedViteHeaders {
  const configUrl = pathToFileURL(path.join(REPO_ROOT, 'vite.config.ts')).href;
  const runnerScript = `
    const mod = await import(${JSON.stringify(configUrl)});
    const rawConfig = mod.default;
    const config = typeof rawConfig === 'function'
      ? await rawConfig({ command: 'serve', mode: 'production' })
      : await rawConfig;
    process.stdout.write(JSON.stringify({
      previewHeaders: config.preview?.headers ?? null,
      serverHeaders: config.server?.headers ?? null,
    }));
  `;

  const run = spawnSync(
    process.execPath,
    ['--input-type=module', '-e', runnerScript],
    {
      cwd: REPO_ROOT,
      encoding: 'utf8',
      maxBuffer: 10 * 1024 * 1024,
    },
  );

  if (run.error) {
    throw run.error;
  }

  if (run.status !== 0) {
    throw new Error(
      `Failed to evaluate vite.config.ts (exit ${String(run.status)}): ${run.stderr}`,
    );
  }

  const parsed: unknown = JSON.parse(run.stdout);

  if (!isEvaluatedViteHeaders(parsed)) {
    throw new Error(`Unexpected vite.config.ts payload: ${run.stdout}`);
  }

  return parsed;
}

describe('vercel.json security headers and Vite preview sync', () => {
  it('preserves the SPA catch-all rewrite rule in vercel.json', () => {
    const raw = fs.readFileSync(DEFAULT_VERCEL_CONFIG_PATH, 'utf8');
    const config = JSON.parse(raw) as VercelConfig;

    expect(config.rewrites).toEqual([
      {
        source: GLOBAL_HEADER_SOURCE,
        destination: '/',
      },
    ]);
  });

  it('defines hardened HTTP security headers without blocking required browser APIs', () => {
    const headers = loadVercelPreviewHeaders();

    expect(headers['X-Content-Type-Options']).toBe('nosniff');
    expect(headers['X-Frame-Options']).toBe('DENY');
    expect(headers['Referrer-Policy']).toBe('no-referrer');

    const permissionsPolicy = headers['Permissions-Policy'];

    expect(permissionsPolicy).toBeDefined();

    const features = parsePermissionsPolicy(permissionsPolicy ?? '');

    for (const restrictedFeature of [
      'accelerometer',
      'autoplay',
      'camera',
      'display-capture',
      'geolocation',
      'gyroscope',
      'magnetometer',
      'microphone',
      'midi',
      'payment',
      'publickey-credentials-get',
      'usb',
    ]) {
      expect(features.get(restrictedFeature)).toBe('()');
    }

    // Rally Draw uses Screen Wake Lock during match timers and Clipboard write
    // in ShareSessionDialog; neither feature may be disabled via `=()`.
    expect(features.get('screen-wake-lock')).not.toBe('()');
    expect(features.get('clipboard-write')).not.toBe('()');

    for (const deprecatedFeature of DEPRECATED_PERMISSIONS_POLICY_FEATURES) {
      expect(features.has(deprecatedFeature)).toBe(false);
    }
  });

  it('defines a strict Content-Security-Policy compatible with Google Fonts and Workbox PWA', () => {
    const headers = loadVercelPreviewHeaders();
    const csp = headers['Content-Security-Policy'];

    expect(csp).toBeDefined();

    const directives = parseCspDirectives(csp ?? '');

    expect(directives.get('default-src')).toEqual(["'self'"]);
    expect(directives.get('base-uri')).toEqual(["'self'"]);
    expect(directives.get('object-src')).toEqual(["'none'"]);
    expect(directives.get('frame-ancestors')).toEqual(["'none'"]);
    expect(directives.get('form-action')).toEqual(["'self'"]);
    expect(directives.get('script-src')).toEqual(["'self'"]);
    expect(directives.get('style-src')).toEqual([
      "'self'",
      "'unsafe-inline'",
      'https://fonts.googleapis.com',
    ]);
    expect(directives.get('font-src')).toEqual([
      "'self'",
      'https://fonts.gstatic.com',
    ]);
    expect(directives.get('img-src')).toEqual(["'self'", 'data:']);
    expect(directives.get('connect-src')).toEqual([
      "'self'",
      'https://fonts.googleapis.com',
      'https://fonts.gstatic.com',
    ]);
    expect(directives.get('worker-src')).toEqual(["'self'"]);
    expect(directives.get('manifest-src')).toEqual(["'self'"]);

    // Avoid `upgrade-insecure-requests` so WebKit E2E runs against
    // http://127.0.0.1:4173 do not rewrite local HTTP asset fetches to HTTPS.
    expect(directives.has('upgrade-insecure-requests')).toBe(false);
  });

  it('rejects malformed, path-scoped, prototype-polluting, or invalid HTTP header definitions', () => {
    expect(() => parseVercelPreviewHeaders('{not-json')).toThrow(
      /Invalid vercel\.json JSON/,
    );
    expect(() => parseVercelPreviewHeaders('[]')).toThrow(
      /root to be a JSON object/,
    );
    expect(() => parseVercelPreviewHeaders('{}')).toThrow(
      /non-empty "headers" array/,
    );
    expect(() =>
      parseVercelPreviewHeaders(JSON.stringify({ headers: [null] })),
    ).toThrow(/header rule at index 0 to be an object/);
    expect(() =>
      parseVercelPreviewHeaders(
        JSON.stringify({
          headers: [{ source: 123, headers: [] }],
        }),
      ),
    ).toThrow(/trimmed non-empty string "source"/);
    expect(() =>
      parseVercelPreviewHeaders(
        JSON.stringify({
          headers: [{ source: ' /(.*) ', headers: [] }],
        }),
      ),
    ).toThrow(/trimmed non-empty string "source"/);
    expect(() =>
      parseVercelPreviewHeaders(
        JSON.stringify({
          headers: [
            {
              source: '/(.*)',
              has: [{ type: 'query', key: 'share' }],
              headers: [{ key: 'X-Frame-Options', value: 'DENY' }],
            },
          ],
        }),
      ),
    ).toThrow(/Conditional header rule/);
    expect(() =>
      parseVercelPreviewHeaders(
        JSON.stringify({
          headers: [
            {
              source: '/(.*)',
              headers: [{ key: 'X-Frame-Options', value: 'DENY' }],
            },
            {
              source: '/sw.js',
              headers: [{ key: 'Cache-Control', value: 'no-cache' }],
            },
          ],
        }),
      ),
    ).toThrow(/Unsupported path-specific header rule source "\/sw\.js"/);
    expect(() =>
      parseVercelPreviewHeaders(
        JSON.stringify({
          headers: [
            {
              source: '/(.*)',
              headers: [{ key: 'X-Frame-Options', value: 'DENY' }],
            },
            {
              source: '/(.*)',
              headers: [{ key: 'Referrer-Policy', value: 'no-referrer' }],
            },
          ],
        }),
      ),
    ).toThrow(/single rule for source "\/\(\.\*\)"/);
    expect(() =>
      parseVercelPreviewHeaders(
        JSON.stringify({
          headers: [{ source: '/(.*)', headers: [] }],
        }),
      ),
    ).toThrow(/define a non-empty "headers" array/);
    expect(() =>
      parseVercelPreviewHeaders(
        JSON.stringify({
          headers: [{ source: '/(.*)', headers: [null] }],
        }),
      ),
    ).toThrow(/header entry at index 0 to be an object/);

    for (const invalidKey of [123, '', ' X-Frame-Options ']) {
      expect(() =>
        parseVercelPreviewHeaders(
          JSON.stringify({
            headers: [
              {
                source: '/(.*)',
                headers: [{ key: invalidKey, value: 'DENY' }],
              },
            ],
          }),
        ),
      ).toThrow(/trimmed non-empty string "key"/);
    }

    for (const invalidValue of [123, '', '   ', ' DENY ']) {
      expect(() =>
        parseVercelPreviewHeaders(
          JSON.stringify({
            headers: [
              {
                source: '/(.*)',
                headers: [{ key: 'X-Frame-Options', value: invalidValue }],
              },
            ],
          }),
        ),
      ).toThrow(/trimmed non-empty string "value"/);
    }

    for (const [badKey, badValue] of [
      ['X-Frame\nOptions', 'DENY'],
      ['X-Frame\0Options', 'DENY'],
      ['X-Frame-Options', 'DENY\r\nInjected: 1'],
      ['X-Frame-Options', 'DENY\0extra'],
    ] as const) {
      expect(() =>
        parseVercelPreviewHeaders(
          JSON.stringify({
            headers: [
              {
                source: '/(.*)',
                headers: [{ key: badKey, value: badValue }],
              },
            ],
          }),
        ),
      ).toThrow(/CR, LF, or NUL control characters/);
    }

    for (const forbiddenKey of [
      '__proto__',
      '__PROTO__',
      'constructor',
      'prototype',
    ]) {
      expect(() =>
        parseVercelPreviewHeaders(
          JSON.stringify({
            headers: [
              {
                source: '/(.*)',
                headers: [{ key: forbiddenKey, value: '1' }],
              },
            ],
          }),
        ),
      ).toThrow(/reserved JavaScript object property name/);
    }

    for (const invalidHeaderName of ['Invalid:Header', 'Bad Key', 'X Header']) {
      expect(() =>
        parseVercelPreviewHeaders(
          JSON.stringify({
            headers: [
              {
                source: '/(.*)',
                headers: [{ key: invalidHeaderName, value: '1' }],
              },
            ],
          }),
        ),
      ).toThrow(/Invalid HTTP header name/);
    }

    for (const invalidHeaderValue of ['DENY\u007f', '値']) {
      expect(() =>
        parseVercelPreviewHeaders(
          JSON.stringify({
            headers: [
              {
                source: '/(.*)',
                headers: [
                  { key: 'X-Frame-Options', value: invalidHeaderValue },
                ],
              },
            ],
          }),
        ),
      ).toThrow(/Invalid HTTP header value/);
    }

    expect(() =>
      parseVercelPreviewHeaders(
        JSON.stringify({
          headers: [
            {
              source: '/(.*)',
              headers: [
                { key: 'X-Frame-Options', value: 'DENY' },
                { key: 'x-frame-options', value: 'SAMEORIGIN' },
              ],
            },
          ],
        }),
      ),
    ).toThrow(/Duplicate header key "x-frame-options"/);
  });

  it('loads custom vercel.json paths and surfaces ENOENT when the file is missing', () => {
    const tempDir = fs.mkdtempSync(
      path.join(os.tmpdir(), 'rally-draw-vercel-headers-'),
    );

    try {
      const missingPath = path.join(tempDir, 'does-not-exist.json');

      expect(() => loadVercelPreviewHeaders(missingPath)).toThrow(/ENOENT/);

      const customPath = path.join(tempDir, 'vercel.json');
      fs.writeFileSync(
        customPath,
        JSON.stringify({
          headers: [
            {
              source: '/(.*)',
              headers: [{ key: 'Referrer-Policy', value: 'no-referrer' }],
            },
          ],
        }),
        'utf8',
      );

      expect(loadVercelPreviewHeaders(customPath)).toEqual({
        'Referrer-Policy': 'no-referrer',
      });
    } finally {
      fs.rmSync(tempDir, { recursive: true, force: true });
    }
  });

  it('syncs vercel.json headers into vite.config.ts preview.headers while leaving server.headers unset', () => {
    const evaluated = evaluateViteConfigHeaders();

    expect(evaluated.previewHeaders).toEqual(loadVercelPreviewHeaders());
    expect(evaluated.serverHeaders).toBeNull();
  });
});
