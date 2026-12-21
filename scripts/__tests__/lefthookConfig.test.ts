// @vitest-environment node

import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import { createRequire } from 'node:module';
import os from 'node:os';
import path from 'node:path';
import { describe, expect, it } from 'vitest';

const REPO_ROOT = path.resolve(import.meta.dirname, '../..');
const require = createRequire(import.meta.url);
// Resolve the JS entry rather than node_modules/.bin/lefthook.cmd so Windows spawnSync avoids EINVAL.
const LEFTHOOK_CLI = require.resolve('lefthook');
const TEST_TIMEOUT_MS = 15_000;

// Minimal PNG signature followed by NUL bytes so Lefthook's binary sniffer classifies it as non-text.
const SYNTHETIC_BINARY_PAYLOAD = Buffer.from([
  0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0x00, 0x00,
]);

function createIsolatedEnv(): NodeJS.ProcessEnv {
  // Strip ambient git/lefthook vars so running tests inside a git hook cannot target the outer repo.
  const sanitized = Object.fromEntries(
    Object.entries(process.env).filter(
      ([key]) => !/^(?:GIT_|LEFTHOOK)/.test(key),
    ),
  );

  return {
    ...sanitized,
    GIT_CONFIG_GLOBAL: os.devNull,
    GIT_CONFIG_SYSTEM: os.devNull,
  };
}

function runCommand(command: string, args: readonly string[], cwd: string) {
  const result = spawnSync(command, args, {
    cwd,
    env: createIsolatedEnv(),
    encoding: 'utf8',
    maxBuffer: 10 * 1024 * 1024,
  });

  if (result.error) {
    throw result.error;
  }

  return result;
}

describe('lefthook.yaml pre-commit configuration', () => {
  it(
    'passes lefthook validate without errors',
    () => {
      const result = runCommand(
        process.execPath,
        [LEFTHOOK_CLI, 'validate'],
        REPO_ROOT,
      );

      expect(result.status).toBe(0);
      expect(`${result.stdout}${result.stderr}`).toContain('all good');
    },
    TEST_TIMEOUT_MS,
  );

  it(
    'skips prettier without warnings when only binary files are staged',
    () => {
      const tempDir = fs.mkdtempSync(
        path.join(os.tmpdir(), 'rally-draw-lefthook-'),
      );

      try {
        const initResult = runCommand('git', ['init'], tempDir);

        expect(initResult.status).toBe(0);

        fs.copyFileSync(
          path.join(REPO_ROOT, 'lefthook.yaml'),
          path.join(tempDir, 'lefthook.yaml'),
        );
        fs.mkdirSync(path.join(tempDir, 'public'), { recursive: true });
        fs.writeFileSync(
          path.join(tempDir, 'public/sample.png'),
          SYNTHETIC_BINARY_PAYLOAD,
        );

        const addResult = runCommand(
          'git',
          ['add', 'public/sample.png'],
          tempDir,
        );

        expect(addResult.status).toBe(0);

        const hookResult = runCommand(
          process.execPath,
          [LEFTHOOK_CLI, 'run', 'pre-commit', '--verbose'],
          tempDir,
        );
        const output = `${hookResult.stdout}\n${hookResult.stderr}`;

        expect(hookResult.status).toBe(0);
        expect(output).not.toContain('Unknown filter type');
        expect(output).not.toContain('pnpm exec prettier');
        // Lefthook v2 prints skipped jobs with their reason (e.g. `prettier · no matching files`).
        expect(output).toMatch(/prettier[^\n]*(?:no matching files|skipped)/i);
      } finally {
        fs.rmSync(tempDir, { recursive: true, force: true });
      }
    },
    TEST_TIMEOUT_MS,
  );
});
