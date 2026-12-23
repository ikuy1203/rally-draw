import { spawnSync, type SpawnSyncReturns } from 'node:child_process';
import fs from 'node:fs';
import { createRequire } from 'node:module';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

export const DEFAULT_REPO_ROOT = path.resolve(import.meta.dirname, '..');

export type LefthookSpawnResult = Pick<
  SpawnSyncReturns<string>,
  'error' | 'status' | 'signal'
>;

export type LefthookRunner = (
  command: string,
  args: readonly string[],
  options: {
    readonly cwd: string;
    readonly env: NodeJS.ProcessEnv;
  },
) => LefthookSpawnResult;

export interface CliOutputStream {
  write(chunk: string): unknown;
}

export interface PrepareLefthookOptions {
  readonly repoRoot?: string;
  readonly env?: NodeJS.ProcessEnv;
  readonly resolveLefthookCli?: () => string | null;
  readonly runLefthook?: LefthookRunner;
}

export interface RunCliOptions extends PrepareLefthookOptions {
  readonly stderr?: CliOutputStream;
}

export type PrepareLefthookSkipReason =
  'ci' | 'disabled' | 'no-git' | 'not-installed';

export type PrepareLefthookOutcome =
  | { readonly status: 'skipped'; readonly reason: PrepareLefthookSkipReason }
  | { readonly status: 'installed' }
  | {
      readonly status: 'failed';
      readonly exitCode: number;
      readonly message: string;
    };

/**
 * Matches playwright.config.ts CI normalization so unset, whitespace-only,
 * `false`, and `0` values are treated as local mode.
 */
export function isCiEnvironment(ciValue: string | undefined): boolean {
  const normalized = ciValue?.trim().toLowerCase();

  return Boolean(normalized) && normalized !== 'false' && normalized !== '0';
}

export function isLefthookDisabled(lefthookValue: string | undefined): boolean {
  const normalized = lefthookValue?.trim().toLowerCase();

  return normalized === '0' || normalized === 'false';
}

function isModuleNotFoundError(error: unknown): boolean {
  if (typeof error !== 'object' || error === null || !('code' in error)) {
    return false;
  }

  const { code } = error;

  return code === 'MODULE_NOT_FOUND' || code === 'ERR_MODULE_NOT_FOUND';
}

/**
 * Resolves the JS entry rather than `node_modules/.bin/lefthook.cmd` so
 * cross-platform `spawnSync` invokes `node` directly (avoiding Windows EINVAL).
 */
export function resolveDefaultLefthookCli(
  fromLocation: string | URL = import.meta.url,
): string | null {
  const require = createRequire(fromLocation);

  try {
    return require.resolve('lefthook');
  } catch (error: unknown) {
    if (isModuleNotFoundError(error)) {
      return null;
    }

    throw error;
  }
}

function runDefaultLefthook(
  command: string,
  args: readonly string[],
  options: {
    readonly cwd: string;
    readonly env: NodeJS.ProcessEnv;
  },
): LefthookSpawnResult {
  return spawnSync(command, args, {
    cwd: options.cwd,
    env: options.env,
    stdio: 'inherit',
  });
}

export function prepareLefthook(
  options: PrepareLefthookOptions = {},
): PrepareLefthookOutcome {
  const repoRoot = path.resolve(options.repoRoot ?? DEFAULT_REPO_ROOT);
  const env = options.env ?? process.env;

  if (isCiEnvironment(env.CI)) {
    return { status: 'skipped', reason: 'ci' };
  }

  if (isLefthookDisabled(env.LEFTHOOK)) {
    return { status: 'skipped', reason: 'disabled' };
  }

  // Supports both standard `.git/` directories and git worktree/submodule `.git` files.
  if (!fs.existsSync(path.join(repoRoot, '.git'))) {
    return { status: 'skipped', reason: 'no-git' };
  }

  const resolveCli =
    options.resolveLefthookCli ??
    (() => resolveDefaultLefthookCli(path.join(repoRoot, 'package.json')));
  const lefthookCli = resolveCli();

  if (lefthookCli === null) {
    return { status: 'skipped', reason: 'not-installed' };
  }

  const runLefthook = options.runLefthook ?? runDefaultLefthook;
  const result = runLefthook(process.execPath, [lefthookCli, 'install'], {
    cwd: repoRoot,
    env,
  });

  if (result.error) {
    return {
      status: 'failed',
      exitCode: 1,
      message: `Failed to run lefthook install: ${result.error.message}`,
    };
  }

  if (result.signal !== null) {
    return {
      status: 'failed',
      exitCode: 1,
      message: `lefthook install terminated by signal ${result.signal}.`,
    };
  }

  if (result.status !== 0) {
    const exitCode = result.status ?? 1;

    return {
      status: 'failed',
      exitCode,
      message: `lefthook install exited with status ${String(exitCode)}.`,
    };
  }

  return { status: 'installed' };
}

function isDirectExecution(): boolean {
  const entryArg = process.argv[1];

  if (!entryArg) {
    return false;
  }

  const currentFilePath = fileURLToPath(import.meta.url);

  try {
    return fs.realpathSync(entryArg) === fs.realpathSync(currentFilePath);
  } catch {
    return path.resolve(entryArg) === path.resolve(currentFilePath);
  }
}

export function runCli(options: RunCliOptions = {}): number {
  const stderr = options.stderr ?? process.stderr;

  try {
    const outcome = prepareLefthook(options);

    if (outcome.status === 'failed') {
      stderr.write(`Error: ${outcome.message}\n`);

      return outcome.exitCode;
    }

    return 0;
  } catch (error: unknown) {
    const message = error instanceof Error ? error.message : String(error);

    stderr.write(`Error: ${message}\n`);

    return 1;
  }
}

if (isDirectExecution()) {
  process.exitCode = runCli();
}
