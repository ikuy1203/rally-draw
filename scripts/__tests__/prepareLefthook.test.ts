// @vitest-environment node

import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { describe, expect, it, vi } from 'vitest';
import {
  isCiEnvironment,
  isLefthookDisabled,
  prepareLefthook,
  resolveDefaultLefthookCli,
  runCli,
} from '../prepare-lefthook';

const REPO_ROOT = path.resolve(import.meta.dirname, '../..');
const PREPARE_SCRIPT = path.join(REPO_ROOT, 'scripts/prepare-lefthook.ts');
const TEST_TIMEOUT_MS = 15_000;

function createIsolatedEnv(
  overrides: NodeJS.ProcessEnv = {},
): NodeJS.ProcessEnv {
  // Strip ambient git, lefthook, and CI vars so tests behave identically in local hooks and CI.
  const sanitized = Object.fromEntries(
    Object.entries(process.env).filter(
      ([key]) => key !== 'CI' && !/^(?:GIT_|LEFTHOOK)/.test(key),
    ),
  );

  return {
    ...sanitized,
    GIT_CONFIG_GLOBAL: os.devNull,
    GIT_CONFIG_SYSTEM: os.devNull,
    ...overrides,
  };
}

function createTempDir(): string {
  return fs.mkdtempSync(path.join(os.tmpdir(), 'rally-draw-prepare-lefthook-'));
}

function runCommand(
  command: string,
  args: readonly string[],
  cwd: string,
  envOverrides: NodeJS.ProcessEnv = {},
) {
  const result = spawnSync(command, args, {
    cwd,
    env: createIsolatedEnv(envOverrides),
    encoding: 'utf8',
    maxBuffer: 10 * 1024 * 1024,
  });

  if (result.error) {
    throw result.error;
  }

  return result;
}

describe('prepare-lefthook environment helpers', () => {
  it('treats unset, whitespace-only, false, and 0 CI values as local mode', () => {
    const localValues: readonly (string | undefined)[] = [
      undefined,
      '',
      '   ',
      'false',
      'FALSE',
      ' False ',
      '0',
      ' 0 ',
    ];

    for (const value of localValues) {
      expect(isCiEnvironment(value)).toBe(false);
    }
  });

  it('treats truthy CI values as CI mode', () => {
    const ciValues = ['true', 'TRUE', ' True ', '1', ' 1 ', 'github'] as const;

    for (const value of ciValues) {
      expect(isCiEnvironment(value)).toBe(true);
    }
  });

  it('detects LEFTHOOK=0 and LEFTHOOK=false opt-out values', () => {
    expect(isLefthookDisabled('0')).toBe(true);
    expect(isLefthookDisabled(' 0 ')).toBe(true);
    expect(isLefthookDisabled('false')).toBe(true);
    expect(isLefthookDisabled(' FALSE ')).toBe(true);

    expect(isLefthookDisabled(undefined)).toBe(false);
    expect(isLefthookDisabled('')).toBe(false);
    expect(isLefthookDisabled('1')).toBe(false);
    expect(isLefthookDisabled('true')).toBe(false);
  });
});

describe('prepareLefthook and runCli unit behavior', () => {
  it('skips installation in CI environments without spawning lefthook', () => {
    const runLefthook = vi.fn();

    const outcome = prepareLefthook({
      repoRoot: REPO_ROOT,
      env: { CI: 'true' },
      runLefthook,
    });

    expect(outcome).toEqual({ status: 'skipped', reason: 'ci' });
    expect(runLefthook).not.toHaveBeenCalled();
  });

  it('skips installation when LEFTHOOK is disabled', () => {
    const runLefthook = vi.fn();

    const outcome = prepareLefthook({
      repoRoot: REPO_ROOT,
      env: { LEFTHOOK: '0' },
      runLefthook,
    });

    expect(outcome).toEqual({ status: 'skipped', reason: 'disabled' });
    expect(runLefthook).not.toHaveBeenCalled();
  });

  it('skips installation when .git does not exist in repoRoot', () => {
    const tempDir = createTempDir();
    const runLefthook = vi.fn();

    try {
      const outcome = prepareLefthook({
        repoRoot: tempDir,
        env: {},
        runLefthook,
      });

      expect(outcome).toEqual({ status: 'skipped', reason: 'no-git' });
      expect(runLefthook).not.toHaveBeenCalled();
    } finally {
      fs.rmSync(tempDir, { recursive: true, force: true });
    }
  });

  it('skips installation cleanly when lefthook package is not installed', () => {
    const runLefthook = vi.fn();

    const outcome = prepareLefthook({
      repoRoot: REPO_ROOT,
      env: {},
      resolveLefthookCli: () => null,
      runLefthook,
    });

    expect(outcome).toEqual({ status: 'skipped', reason: 'not-installed' });
    expect(runLefthook).not.toHaveBeenCalled();
  });

  it('returns null from resolveDefaultLefthookCli when resolved outside node_modules', () => {
    const tempDir = createTempDir();

    try {
      const syntheticPackageJson = path.join(tempDir, 'package.json');
      fs.writeFileSync(syntheticPackageJson, '{}\n');

      expect(resolveDefaultLefthookCli(syntheticPackageJson)).toBeNull();
    } finally {
      fs.rmSync(tempDir, { recursive: true, force: true });
    }
  });

  it('propagates non-zero exit codes and writes diagnostics to stderr', () => {
    const stderrChunks: string[] = [];

    const exitCode = runCli({
      repoRoot: REPO_ROOT,
      env: {},
      resolveLefthookCli: () => '/fake/lefthook.js',
      runLefthook: () => ({ error: undefined, status: 2, signal: null }),
      stderr: {
        write(chunk: string) {
          stderrChunks.push(chunk);
        },
      },
    });

    expect(exitCode).toBe(2);
    expect(stderrChunks.join('')).toContain(
      'lefthook install exited with status 2',
    );
  });

  it('returns exit code 1 when spawning lefthook fails with an error', () => {
    const stderrChunks: string[] = [];

    const exitCode = runCli({
      repoRoot: REPO_ROOT,
      env: {},
      resolveLefthookCli: () => '/fake/lefthook.js',
      runLefthook: () => ({
        error: new Error('ENOENT'),
        status: null,
        signal: null,
      }),
      stderr: {
        write(chunk: string) {
          stderrChunks.push(chunk);
        },
      },
    });

    expect(exitCode).toBe(1);
    expect(stderrChunks.join('')).toContain('ENOENT');
  });

  it('returns exit code 1 when lefthook terminates by signal', () => {
    const stderrChunks: string[] = [];

    const exitCode = runCli({
      repoRoot: REPO_ROOT,
      env: {},
      resolveLefthookCli: () => '/fake/lefthook.js',
      runLefthook: () => ({
        error: undefined,
        status: null,
        signal: 'SIGTERM',
      }),
      stderr: {
        write(chunk: string) {
          stderrChunks.push(chunk);
        },
      },
    });

    expect(exitCode).toBe(1);
    expect(stderrChunks.join('')).toContain('SIGTERM');
  });
});

describe('prepare-lefthook integration with real git repository', () => {
  it(
    'installs pre-commit hook locally, is idempotent, and skips when CI=true',
    () => {
      const tempDir = createTempDir();

      try {
        const initResult = runCommand('git', ['init'], tempDir);

        expect(initResult.status).toBe(0);

        fs.copyFileSync(
          path.join(REPO_ROOT, 'lefthook.yaml'),
          path.join(tempDir, 'lefthook.yaml'),
        );

        const preCommitPath = path.join(tempDir, '.git/hooks/pre-commit');

        // CI mode should exit 0 without creating hooks.
        const ciOutcome = prepareLefthook({
          repoRoot: tempDir,
          env: createIsolatedEnv({ CI: 'true' }),
        });

        expect(ciOutcome).toEqual({ status: 'skipped', reason: 'ci' });
        expect(fs.existsSync(preCommitPath)).toBe(false);

        // Local mode installs .git/hooks/pre-commit.
        const firstInstall = prepareLefthook({
          repoRoot: tempDir,
          env: createIsolatedEnv(),
        });

        expect(firstInstall).toEqual({ status: 'installed' });
        expect(fs.existsSync(preCommitPath)).toBe(true);
        expect(fs.readFileSync(preCommitPath, 'utf8')).toContain('lefthook');

        // Running a second time remains idempotent.
        const secondInstall = prepareLefthook({
          repoRoot: tempDir,
          env: createIsolatedEnv(),
        });

        expect(secondInstall).toEqual({ status: 'installed' });
        expect(fs.existsSync(`${preCommitPath}.old`)).toBe(false);
      } finally {
        fs.rmSync(tempDir, { recursive: true, force: true });
      }
    },
    TEST_TIMEOUT_MS,
  );

  it(
    'exits 0 cleanly when executed directly via node with CI=true',
    () => {
      const result = runCommand(process.execPath, [PREPARE_SCRIPT], REPO_ROOT, {
        CI: 'true',
      });

      expect(result.status).toBe(0);
      expect(result.stderr).toBe('');
    },
    TEST_TIMEOUT_MS,
  );
});
