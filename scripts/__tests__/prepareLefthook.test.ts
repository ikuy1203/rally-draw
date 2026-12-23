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

function withTempGitRepo<T>(
  options: { readonly gitAsFile?: boolean },
  fn: (repoRoot: string) => T,
): T {
  const tempDir = createTempDir();

  try {
    const gitPath = path.join(tempDir, '.git');

    if (options.gitAsFile) {
      fs.writeFileSync(gitPath, 'gitdir: /synthetic/.git/worktrees/feature\n');
    } else {
      fs.mkdirSync(gitPath);
    }

    return fn(tempDir);
  } finally {
    fs.rmSync(tempDir, { recursive: true, force: true });
  }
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
    withTempGitRepo({}, (repoRoot) => {
      const runLefthook = vi.fn();

      const outcome = prepareLefthook({
        repoRoot,
        env: { CI: 'true' },
        resolveLefthookCli: () => '/fake/lefthook.js',
        runLefthook,
      });

      expect(outcome).toEqual({ status: 'skipped', reason: 'ci' });
      expect(runLefthook).not.toHaveBeenCalled();
    });
  });

  it('skips installation when LEFTHOOK is disabled with 0 or false', () => {
    withTempGitRepo({}, (repoRoot) => {
      for (const value of ['0', 'false', ' FALSE ']) {
        const runLefthook = vi.fn();

        const outcome = prepareLefthook({
          repoRoot,
          env: { LEFTHOOK: value },
          resolveLefthookCli: () => '/fake/lefthook.js',
          runLefthook,
        });

        expect(outcome).toEqual({ status: 'skipped', reason: 'disabled' });
        expect(runLefthook).not.toHaveBeenCalled();
      }
    });
  });

  it('skips installation when .git does not exist in repoRoot', () => {
    const tempDir = createTempDir();
    const runLefthook = vi.fn();

    try {
      const outcome = prepareLefthook({
        repoRoot: tempDir,
        env: {},
        resolveLefthookCli: () => '/fake/lefthook.js',
        runLefthook,
      });

      expect(outcome).toEqual({ status: 'skipped', reason: 'no-git' });
      expect(runLefthook).not.toHaveBeenCalled();
    } finally {
      fs.rmSync(tempDir, { recursive: true, force: true });
    }
  });

  it('skips installation cleanly when lefthook package is not installed in repoRoot', () => {
    withTempGitRepo({}, (repoRoot) => {
      const runLefthook = vi.fn();

      const outcome = prepareLefthook({
        repoRoot,
        env: {},
        runLefthook,
      });

      expect(outcome).toEqual({ status: 'skipped', reason: 'not-installed' });
      expect(runLefthook).not.toHaveBeenCalled();
    });
  });

  it('resolves relative repoRoot paths before invoking createRequire and runLefthook', () => {
    withTempGitRepo({}, (repoRoot) => {
      const relativeRepoRoot = path.relative(process.cwd(), repoRoot);
      const runLefthook = vi.fn(() => ({
        error: undefined,
        status: 0,
        signal: null,
      }));

      // Default resolver must not throw ERR_INVALID_ARG_VALUE when repoRoot is relative.
      const skippedOutcome = prepareLefthook({
        repoRoot: relativeRepoRoot,
        env: {},
        runLefthook,
      });

      expect(skippedOutcome).toEqual({
        status: 'skipped',
        reason: 'not-installed',
      });
      expect(runLefthook).not.toHaveBeenCalled();

      // Resolved absolute path is forwarded as cwd to runLefthook.
      const installedOutcome = prepareLefthook({
        repoRoot: relativeRepoRoot,
        env: {},
        resolveLefthookCli: () => '/fake/lefthook.js',
        runLefthook,
      });

      expect(installedOutcome).toEqual({ status: 'installed' });
      expect(runLefthook).toHaveBeenCalledWith(
        process.execPath,
        ['/fake/lefthook.js', 'install'],
        { cwd: repoRoot, env: {} },
      );
    });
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

  it('invokes lefthook install with expected arguments for local CI values and worktree .git files', () => {
    for (const gitAsFile of [false, true]) {
      withTempGitRepo({ gitAsFile }, (repoRoot) => {
        for (const ci of [undefined, 'false', '0']) {
          const env: NodeJS.ProcessEnv = ci === undefined ? {} : { CI: ci };
          const runLefthook = vi.fn(() => ({
            error: undefined,
            status: 0,
            signal: null,
          }));

          const outcome = prepareLefthook({
            repoRoot,
            env,
            resolveLefthookCli: () => '/fake/lefthook.js',
            runLefthook,
          });

          expect(outcome).toEqual({ status: 'installed' });
          expect(runLefthook).toHaveBeenCalledWith(
            process.execPath,
            ['/fake/lefthook.js', 'install'],
            { cwd: repoRoot, env },
          );
        }
      });
    }
  });

  it('propagates non-zero exit codes and writes diagnostics to stderr', () => {
    withTempGitRepo({}, (repoRoot) => {
      const stderrChunks: string[] = [];

      const exitCode = runCli({
        repoRoot,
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
  });

  it('falls back to exit code 1 when status and signal are both null', () => {
    withTempGitRepo({}, (repoRoot) => {
      const stderrChunks: string[] = [];

      const exitCode = runCli({
        repoRoot,
        env: {},
        resolveLefthookCli: () => '/fake/lefthook.js',
        runLefthook: () => ({ error: undefined, status: null, signal: null }),
        stderr: {
          write(chunk: string) {
            stderrChunks.push(chunk);
          },
        },
      });

      expect(exitCode).toBe(1);
      expect(stderrChunks.join('')).toContain(
        'lefthook install exited with status 1',
      );
    });
  });

  it('returns exit code 1 when spawning lefthook fails with an error', () => {
    withTempGitRepo({}, (repoRoot) => {
      const stderrChunks: string[] = [];

      const exitCode = runCli({
        repoRoot,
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
  });

  it('returns exit code 1 when lefthook terminates by signal', () => {
    withTempGitRepo({}, (repoRoot) => {
      const stderrChunks: string[] = [];

      const exitCode = runCli({
        repoRoot,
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

  it('catches unexpected thrown Error and non-Error values in runCli', () => {
    withTempGitRepo({}, (repoRoot) => {
      for (const thrown of [new Error('unexpected failure'), 'raw-failure']) {
        const stderrChunks: string[] = [];

        const exitCode = runCli({
          repoRoot,
          env: {},
          resolveLefthookCli: () => {
            // eslint-disable-next-line @typescript-eslint/only-throw-error -- Intentionally throw non-Error values to test String(error) fallback.
            throw thrown;
          },
          stderr: {
            write(chunk: string) {
              stderrChunks.push(chunk);
            },
          },
        });

        expect(exitCode).toBe(1);
        expect(stderrChunks.join('')).toContain(
          thrown instanceof Error ? thrown.message : thrown,
        );
      }
    });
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
        const resolveFromRepo = () => resolveDefaultLefthookCli();

        // CI mode should exit 0 without creating hooks.
        const ciOutcome = prepareLefthook({
          repoRoot: tempDir,
          env: createIsolatedEnv({ CI: 'true' }),
          resolveLefthookCli: resolveFromRepo,
        });

        expect(ciOutcome).toEqual({ status: 'skipped', reason: 'ci' });
        expect(fs.existsSync(preCommitPath)).toBe(false);

        // Local mode installs .git/hooks/pre-commit.
        const firstInstall = prepareLefthook({
          repoRoot: tempDir,
          env: createIsolatedEnv(),
          resolveLefthookCli: resolveFromRepo,
        });

        expect(firstInstall).toEqual({ status: 'installed' });
        expect(fs.existsSync(preCommitPath)).toBe(true);
        expect(fs.readFileSync(preCommitPath, 'utf8')).toContain('lefthook');

        // Running a second time remains idempotent.
        const secondInstall = prepareLefthook({
          repoRoot: tempDir,
          env: createIsolatedEnv(),
          resolveLefthookCli: resolveFromRepo,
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
    'exits 0 cleanly when executed directly via node with CI=true or LEFTHOOK=0',
    () => {
      for (const envOverrides of [{ CI: 'true' }, { LEFTHOOK: '0' }]) {
        const result = runCommand(
          process.execPath,
          [PREPARE_SCRIPT],
          REPO_ROOT,
          envOverrides,
        );

        expect(result.status).toBe(0);
        expect(result.stderr).toBe('');
      }
    },
    TEST_TIMEOUT_MS,
  );
});
