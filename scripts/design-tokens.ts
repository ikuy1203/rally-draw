import { spawnSync, type SpawnSyncReturns } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

export const DEFAULT_REPO_ROOT = path.resolve(import.meta.dirname, '..');
export const DEFAULT_DESIGN_MD_REL = '.stitch/DESIGN.md';
export const DEFAULT_TOKENS_FILE_REL = 'src/styles/stitch-tokens.css';

const DEFAULT_MAX_BUFFER = 10 * 1024 * 1024;
const MAX_DIAGNOSTIC_DETAIL_LENGTH = 200;

export interface DesignTokensPaths {
  repoRoot?: string;
  designMdPath?: string;
  tokensFilePath?: string;
}

export interface GitDiffSpawnOptions {
  readonly cwd: string;
  readonly maxBuffer: number;
}

export type GitDiffSpawnResult = Pick<
  SpawnSyncReturns<string>,
  'error' | 'status' | 'signal' | 'stdout' | 'stderr'
>;

export type GitDiffRunner = (
  args: readonly string[],
  options: GitDiffSpawnOptions,
) => GitDiffSpawnResult;

export interface ComputeUnifiedDiffOptions {
  readonly runGitDiff?: GitDiffRunner;
  readonly maxBuffer?: number;
}

export interface CheckDesignTokensOptions extends DesignTokensPaths {
  readonly diffOptions?: ComputeUnifiedDiffOptions;
}

export interface CliOutputStream {
  write(chunk: string): unknown;
}

export interface RunCliOptions {
  readonly paths?: DesignTokensPaths;
  readonly diffOptions?: ComputeUnifiedDiffOptions;
  readonly stdout?: CliOutputStream;
  readonly stderr?: CliOutputStream;
}

/**
 * Result of checking whether the committed tokens CSS matches `DESIGN.md`.
 * When `reason === 'mismatch'`, `diff` holds either a unified diff from
 * `git diff` or a concise fallback diagnostic if the diff could not be produced.
 */
export type DesignTokensCheckResult =
  | { readonly inSync: true }
  | {
      readonly inSync: false;
      readonly reason: 'missing' | 'mismatch';
      readonly diff: string;
    };

function resolvePackageBin(
  repoRoot: string,
  packageName: string,
  binName: string,
): string {
  const pkgDir = path.join(repoRoot, 'node_modules', ...packageName.split('/'));
  const pkgJsonPath = path.join(pkgDir, 'package.json');
  const parsed: unknown = JSON.parse(fs.readFileSync(pkgJsonPath, 'utf8'));

  if (typeof parsed !== 'object' || parsed === null || !('bin' in parsed)) {
    throw new Error(`Missing "bin" field in ${pkgJsonPath}.`);
  }

  const { bin } = parsed;
  let relativeBin: string | undefined;

  if (typeof bin === 'string') {
    relativeBin = bin;
  } else if (
    typeof bin === 'object' &&
    bin !== null &&
    Object.hasOwn(bin, binName)
  ) {
    const candidate = (bin as Record<string, unknown>)[binName];

    if (typeof candidate === 'string') {
      relativeBin = candidate;
    }
  }

  if (!relativeBin) {
    throw new Error(`Could not locate "${binName}" binary in ${pkgJsonPath}.`);
  }

  return path.resolve(pkgDir, relativeBin);
}

function runNodeBin(
  binPath: string,
  args: readonly string[],
  options: { cwd: string; input?: string; label: string },
): string {
  const result = spawnSync(process.execPath, [binPath, ...args], {
    cwd: options.cwd,
    input: options.input,
    encoding: 'utf8',
    maxBuffer: DEFAULT_MAX_BUFFER,
  });

  if (result.error) {
    throw new Error(
      `${options.label} failed to execute: ${result.error.message}`,
    );
  }

  if (result.status !== 0) {
    const details = result.stderr.trim() || result.stdout.trim();
    const exitSummary =
      result.signal !== null
        ? `terminated by signal ${result.signal}`
        : `exited with code ${String(result.status)}`;

    throw new Error(
      details
        ? `${options.label} ${exitSummary}:\n${details}`
        : `${options.label} ${exitSummary}.`,
    );
  }

  return result.stdout;
}

function resolveDesignTokensPaths(options: DesignTokensPaths = {}): {
  repoRoot: string;
  designMdPath: string;
  tokensFilePath: string;
} {
  const repoRoot = path.resolve(options.repoRoot ?? DEFAULT_REPO_ROOT);

  return {
    repoRoot,
    designMdPath: path.resolve(
      repoRoot,
      options.designMdPath ?? DEFAULT_DESIGN_MD_REL,
    ),
    tokensFilePath: path.resolve(
      repoRoot,
      options.tokensFilePath ?? DEFAULT_TOKENS_FILE_REL,
    ),
  };
}

function isErrnoException(error: unknown): error is NodeJS.ErrnoException {
  return typeof error === 'object' && error !== null && 'code' in error;
}

export function generateDesignTokensCss(
  options: DesignTokensPaths = {},
): string {
  const { repoRoot, designMdPath } = resolveDesignTokensPaths(options);

  const designmdBin = resolvePackageBin(
    repoRoot,
    '@google/design.md',
    'designmd',
  );
  const prettierBin = resolvePackageBin(repoRoot, 'prettier', 'prettier');

  const rawCss = runNodeBin(
    designmdBin,
    ['export', '--format', 'css-tailwind', designMdPath],
    { cwd: repoRoot, label: 'designmd export' },
  );

  return runNodeBin(
    prettierBin,
    [
      '--config',
      path.join(repoRoot, 'prettier.config.js'),
      '--stdin-filepath',
      path.join(repoRoot, DEFAULT_TOKENS_FILE_REL),
    ],
    { cwd: repoRoot, input: rawCss, label: 'prettier' },
  );
}

function resolveRealPath(targetPath: string): string {
  try {
    return fs.realpathSync(targetPath);
  } catch {
    // Fall back to lexical resolution when the target does not exist or cannot
    // be traversed so git diff can surface a diagnostic instead of crashing.
    return path.resolve(targetPath);
  }
}

function formatDiffTargetArg(repoRoot: string, targetPath: string): string {
  const relative = path.relative(repoRoot, targetPath);

  if (
    relative &&
    relative !== '..' &&
    !relative.startsWith(`..${path.sep}`) &&
    !path.isAbsolute(relative)
  ) {
    return relative;
  }

  return targetPath;
}

function formatDisplayPath(repoRoot: string, targetPath: string): string {
  const formatted = formatDiffTargetArg(repoRoot, targetPath);

  return formatted === targetPath
    ? targetPath
    : formatted.split(path.sep).join('/');
}

function defaultRunGitDiff(
  args: readonly string[],
  options: GitDiffSpawnOptions,
): GitDiffSpawnResult {
  return spawnSync('git', [...args], {
    cwd: options.cwd,
    encoding: 'utf8',
    maxBuffer: options.maxBuffer,
  });
}

function summarizeDiagnosticDetail(raw: string | null | undefined): string {
  if (!raw) {
    return '';
  }

  const firstLine =
    raw
      .split(/\r?\n/)
      .map((line) => line.trim())
      .find((line) => line.length > 0) ?? '';

  if (firstLine.length <= MAX_DIAGNOSTIC_DETAIL_LENGTH) {
    return firstLine;
  }

  return `${firstLine.slice(0, MAX_DIAGNOSTIC_DETAIL_LENGTH - 3)}...`;
}

function formatDiffFallbackDiagnostic(diffResult: GitDiffSpawnResult): string {
  if (diffResult.error) {
    const code =
      isErrnoException(diffResult.error) && diffResult.error.code
        ? diffResult.error.code
        : undefined;
    const message = summarizeDiagnosticDetail(diffResult.error.message);
    const codePrefix = code && !message.includes(code) ? ` (${code})` : '';

    return message
      ? `(Unable to generate unified diff${codePrefix}: ${message})`
      : `(Unable to generate unified diff${codePrefix})`;
  }

  if (diffResult.signal !== null) {
    return `(Unable to generate unified diff: git diff terminated by signal ${diffResult.signal})`;
  }

  if (diffResult.status === 0) {
    return '(Unable to generate unified diff: git diff reported no differences)';
  }

  if (diffResult.status !== 1) {
    const details = summarizeDiagnosticDetail(diffResult.stderr);
    const statusLabel =
      diffResult.status === null
        ? 'unknown status'
        : `code ${String(diffResult.status)}`;

    return details
      ? `(Unable to generate unified diff: git diff exited with ${statusLabel}: ${details})`
      : `(Unable to generate unified diff: git diff exited with ${statusLabel})`;
  }

  const details = summarizeDiagnosticDetail(diffResult.stderr);

  return details
    ? `(Unable to generate unified diff: git diff returned no output: ${details})`
    : '(Unable to generate unified diff: git diff returned no output)';
}

/**
 * Computes a unified diff between `actualFilePath` and `expectedCss` via
 * `git diff --no-index`. Returns a concise single-line diagnostic string if
 * `git diff` fails or cannot produce output.
 */
export function computeUnifiedDiff(
  repoRoot: string,
  actualFilePath: string,
  expectedCss: string,
  options: ComputeUnifiedDiffOptions = {},
): string {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'rally-draw-tokens-'));

  try {
    // Resolve symlinks on both paths so git diff compares regular file contents
    // instead of a symlink entry (mode 120000), while keeping relative paths
    // when repoRoot lives under a symlinked dir (e.g. /var -> /private/var).
    const resolvedRepoRoot = resolveRealPath(repoRoot);
    const resolvedActualPath = resolveRealPath(actualFilePath);
    const expectedFilePath = path.join(
      tmpDir,
      path.basename(resolvedActualPath),
    );

    fs.writeFileSync(expectedFilePath, expectedCss, 'utf8');

    const diffArgs = [
      '--no-pager',
      'diff',
      '--no-index',
      '--no-ext-diff',
      '--no-color',
      '--no-textconv',
      '--src-prefix=a/',
      '--dst-prefix=b/',
      '--',
      formatDiffTargetArg(resolvedRepoRoot, resolvedActualPath),
      expectedFilePath,
    ] as const;

    const runGit = options.runGitDiff ?? defaultRunGitDiff;
    const diffResult = runGit(diffArgs, {
      cwd: resolvedRepoRoot,
      maxBuffer: options.maxBuffer ?? DEFAULT_MAX_BUFFER,
    });

    if (!diffResult.error && diffResult.status === 1 && diffResult.stdout) {
      return diffResult.stdout;
    }

    return formatDiffFallbackDiagnostic(diffResult);
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
}

export function checkDesignTokensSync(
  options: CheckDesignTokensOptions = {},
): DesignTokensCheckResult {
  const { repoRoot, tokensFilePath } = resolveDesignTokensPaths(options);
  const expectedCss = generateDesignTokensCss(options);

  let actualCss: string;

  try {
    actualCss = fs.readFileSync(tokensFilePath, 'utf8');
  } catch (error: unknown) {
    if (isErrnoException(error) && error.code === 'ENOENT') {
      return { inSync: false, reason: 'missing', diff: '' };
    }

    throw error;
  }

  if (actualCss === expectedCss) {
    return { inSync: true };
  }

  return {
    inSync: false,
    reason: 'mismatch',
    diff: computeUnifiedDiff(
      repoRoot,
      tokensFilePath,
      expectedCss,
      options.diffOptions,
    ),
  };
}

export function writeDesignTokensCss(options: DesignTokensPaths = {}): string {
  const { tokensFilePath } = resolveDesignTokensPaths(options);
  const expectedCss = generateDesignTokensCss(options);

  fs.mkdirSync(path.dirname(tokensFilePath), { recursive: true });
  fs.writeFileSync(tokensFilePath, expectedCss, 'utf8');

  return expectedCss;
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

export function runCli(
  args: readonly string[],
  options: RunCliOptions = {},
): number {
  const stdout = options.stdout ?? process.stdout;
  const stderr = options.stderr ?? process.stderr;

  try {
    const [command, ...rest] = args;

    if (rest.length > 0 || (command !== '--check' && command !== '--write')) {
      stderr.write('Usage: node scripts/design-tokens.ts <--check|--write>\n');

      return 2;
    }

    const { paths } = options;
    const resolved = resolveDesignTokensPaths(paths);
    const tokensLabel = formatDisplayPath(
      resolved.repoRoot,
      resolved.tokensFilePath,
    );
    const designMdLabel = formatDisplayPath(
      resolved.repoRoot,
      resolved.designMdPath,
    );

    if (command === '--write') {
      writeDesignTokensCss(paths);
      stdout.write(`Updated ${tokensLabel}\n`);

      return 0;
    }

    const result = checkDesignTokensSync({
      ...paths,
      diffOptions: options.diffOptions,
    });

    if (result.inSync) {
      stdout.write(`${tokensLabel} is in sync with ${designMdLabel}.\n`);

      return 0;
    }

    if (result.reason === 'missing') {
      stderr.write(
        `Error: ${tokensLabel} does not exist.\n` +
          `Run "pnpm design:export" to generate it from ${designMdLabel}.\n`,
      );

      return 1;
    }

    stderr.write(
      `Error: ${tokensLabel} is out of sync with ${designMdLabel}.\n`,
    );

    if (result.diff) {
      const diffWithNewline = result.diff.endsWith('\n')
        ? result.diff
        : `${result.diff}\n`;

      stderr.write(`\n${diffWithNewline}\n`);
    }

    stderr.write(`Run "pnpm design:export" to regenerate ${tokensLabel}.\n`);

    return 1;
  } catch (error: unknown) {
    const message = error instanceof Error ? error.message : String(error);

    stderr.write(`Error: ${message}\n`);

    return 1;
  }
}

if (isDirectExecution()) {
  process.exitCode = runCli(process.argv.slice(2));
}
