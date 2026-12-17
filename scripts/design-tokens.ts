import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

export const DEFAULT_REPO_ROOT = path.resolve(import.meta.dirname, '..');
export const DEFAULT_DESIGN_MD_REL = '.stitch/DESIGN.md';
export const DEFAULT_TOKENS_FILE_REL = 'src/styles/stitch-tokens.css';

export interface DesignTokensPaths {
  repoRoot?: string;
  designMdPath?: string;
  tokensFilePath?: string;
}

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
    maxBuffer: 10 * 1024 * 1024,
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

function computeUnifiedDiff(
  repoRoot: string,
  actualFilePath: string,
  expectedCss: string,
): string {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'rally-draw-tokens-'));

  try {
    const expectedFilePath = path.join(tmpDir, path.basename(actualFilePath));

    fs.writeFileSync(expectedFilePath, expectedCss, 'utf8');

    const diffResult = spawnSync(
      'git',
      [
        '--no-pager',
        'diff',
        '--no-index',
        '--no-ext-diff',
        '--no-color',
        '--no-textconv',
        '--',
        formatDiffTargetArg(repoRoot, actualFilePath),
        expectedFilePath,
      ],
      {
        cwd: repoRoot,
        encoding: 'utf8',
        maxBuffer: 10 * 1024 * 1024,
      },
    );

    if (!diffResult.error && diffResult.status === 1 && diffResult.stdout) {
      return diffResult.stdout;
    }

    return '';
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
}

export function checkDesignTokensSync(
  options: DesignTokensPaths = {},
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
    diff: computeUnifiedDiff(repoRoot, tokensFilePath, expectedCss),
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

function runCli(args: readonly string[]): void {
  const [command, ...rest] = args;

  if (rest.length > 0 || (command !== '--check' && command !== '--write')) {
    process.stderr.write(
      'Usage: node scripts/design-tokens.ts <--check|--write>\n',
    );
    process.exitCode = 2;

    return;
  }

  if (command === '--write') {
    writeDesignTokensCss();
    process.stdout.write(`Updated ${DEFAULT_TOKENS_FILE_REL}\n`);

    return;
  }

  const result = checkDesignTokensSync();

  if (result.inSync) {
    process.stdout.write(
      `${DEFAULT_TOKENS_FILE_REL} is in sync with ${DEFAULT_DESIGN_MD_REL}.\n`,
    );

    return;
  }

  if (result.reason === 'missing') {
    process.stderr.write(
      `Error: ${DEFAULT_TOKENS_FILE_REL} does not exist.\n` +
        `Run "pnpm design:export" to generate it from ${DEFAULT_DESIGN_MD_REL}.\n`,
    );
    process.exitCode = 1;

    return;
  }

  process.stderr.write(
    `Error: ${DEFAULT_TOKENS_FILE_REL} is out of sync with ${DEFAULT_DESIGN_MD_REL}.\n`,
  );

  if (result.diff) {
    process.stderr.write(`\n${result.diff}\n`);
  }

  process.stderr.write(
    `Run "pnpm design:export" to regenerate ${DEFAULT_TOKENS_FILE_REL}.\n`,
  );
  process.exitCode = 1;
}

if (isDirectExecution()) {
  try {
    runCli(process.argv.slice(2));
  } catch (error: unknown) {
    const message = error instanceof Error ? error.message : String(error);

    process.stderr.write(`Error: ${message}\n`);
    process.exitCode = 1;
  }
}
