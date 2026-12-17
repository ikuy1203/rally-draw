// @vitest-environment node

import { spawnSync } from 'node:child_process';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { describe, expect, it } from 'vitest';

const REPO_ROOT = path.resolve(import.meta.dirname, '../..');

interface EvaluatedPlaywrightCase {
  readonly ci: string | null;
  readonly forbidOnly: unknown;
  readonly command: unknown;
  readonly reuseExistingServer: unknown;
}

const STRICT_PREVIEW_COMMAND =
  'pnpm preview --port 4173 --host 127.0.0.1 --strictPort';

function isEvaluatedPlaywrightCase(
  value: unknown,
): value is EvaluatedPlaywrightCase {
  return (
    typeof value === 'object' &&
    value !== null &&
    'ci' in value &&
    'forbidOnly' in value &&
    'command' in value &&
    'reuseExistingServer' in value
  );
}

function evaluatePlaywrightConfigBatch(
  ciValues: readonly (string | undefined)[],
): EvaluatedPlaywrightCase[] {
  const configUrl = pathToFileURL(
    path.join(REPO_ROOT, 'playwright.config.ts'),
  ).href;

  const runnerScript = `
    const rawCases = JSON.parse(process.env.PLAYWRIGHT_TEST_CASES ?? '[]');
    const results = [];
    for (let i = 0; i < rawCases.length; i += 1) {
      const ci = rawCases[i];
      if (ci === null) {
        delete process.env.CI;
      } else {
        process.env.CI = ci;
      }
      const mod = await import(${JSON.stringify(configUrl)} + '?case=' + String(i));
      const config = mod.default;
      results.push({
        ci,
        forbidOnly: config.forbidOnly,
        command: config.webServer?.command,
        reuseExistingServer: config.webServer?.reuseExistingServer,
      });
    }
    process.stdout.write(JSON.stringify(results));
  `;

  const serializedCases = JSON.stringify(
    ciValues.map((value) => value ?? null),
  );

  const run = spawnSync(
    process.execPath,
    ['--input-type=module', '-e', runnerScript],
    {
      cwd: REPO_ROOT,
      env: {
        ...process.env,
        PLAYWRIGHT_TEST_CASES: serializedCases,
      },
      encoding: 'utf8',
      maxBuffer: 10 * 1024 * 1024,
    },
  );

  if (run.error) {
    throw run.error;
  }

  if (run.status !== 0) {
    throw new Error(
      `Failed to evaluate playwright.config.ts (exit ${String(run.status)}): ${run.stderr}`,
    );
  }

  const parsed: unknown = JSON.parse(run.stdout);

  if (!Array.isArray(parsed) || !parsed.every(isEvaluatedPlaywrightCase)) {
    throw new Error(`Unexpected evaluation payload: ${run.stdout}`);
  }

  return parsed;
}

describe('playwright.config.ts environment and preview hardening', () => {
  it('treats unset, whitespace-only, false, and 0 CI values as local mode', () => {
    const localCases: readonly (string | undefined)[] = [
      undefined,
      '',
      '   ',
      'false',
      'FALSE',
      ' False ',
      '0',
      ' 0 ',
    ];

    const results = evaluatePlaywrightConfigBatch(localCases);

    expect(results).toEqual(
      localCases.map((ci) => ({
        ci: ci ?? null,
        forbidOnly: false,
        command: `pnpm build && ${STRICT_PREVIEW_COMMAND}`,
        reuseExistingServer: true,
      })),
    );
  });

  it('treats truthy CI values as CI mode with --strictPort preview command', () => {
    const ciCases = ['true', 'TRUE', ' True ', '1', ' 1 ', 'github'] as const;

    const results = evaluatePlaywrightConfigBatch(ciCases);

    expect(results).toEqual(
      ciCases.map((ci) => ({
        ci,
        forbidOnly: true,
        command: STRICT_PREVIEW_COMMAND,
        reuseExistingServer: false,
      })),
    );
  });
});
