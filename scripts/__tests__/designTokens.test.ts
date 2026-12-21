// @vitest-environment node

import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import {
  checkDesignTokensSync,
  type CliOutputStream,
  computeUnifiedDiff,
  DEFAULT_DESIGN_MD_REL,
  DEFAULT_REPO_ROOT,
  DEFAULT_TOKENS_FILE_REL,
  type GitDiffSpawnResult,
  runCli,
  writeDesignTokensCss,
} from '../design-tokens';

// Subprocess-heavy tests spawn designmd, prettier, and git multiple times;
// give slow CI runners headroom above Vitest's 5s default.
const SUBPROCESS_TEST_TIMEOUT_MS = 30_000;

const tempDirs: string[] = [];

function createTempDir(prefix = 'rally-draw-tokens-test-'): string {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), prefix));

  tempDirs.push(dir);

  return dir;
}

function createTempWorkspace(): {
  dir: string;
  designMdPath: string;
  tokensFilePath: string;
} {
  const dir = createTempDir();
  const designMdPath = path.join(dir, 'DESIGN.md');
  const tokensFilePath = path.join(dir, 'stitch-tokens.css');

  fs.copyFileSync(
    path.join(DEFAULT_REPO_ROOT, DEFAULT_DESIGN_MD_REL),
    designMdPath,
  );
  fs.copyFileSync(
    path.join(DEFAULT_REPO_ROOT, DEFAULT_TOKENS_FILE_REL),
    tokensFilePath,
  );

  return { dir, designMdPath, tokensFilePath };
}

function createFakeRepoWorkspace(): {
  repoRoot: string;
  designMdPath: string;
  tokensFilePath: string;
} {
  const repoRoot = createTempDir('rally-draw-fake-repo-');
  const designMdPath = path.join(repoRoot, DEFAULT_DESIGN_MD_REL);
  const tokensFilePath = path.join(repoRoot, DEFAULT_TOKENS_FILE_REL);

  fs.symlinkSync(
    path.join(DEFAULT_REPO_ROOT, 'node_modules'),
    path.join(repoRoot, 'node_modules'),
    'junction',
  );
  fs.copyFileSync(
    path.join(DEFAULT_REPO_ROOT, 'prettier.config.js'),
    path.join(repoRoot, 'prettier.config.js'),
  );

  fs.mkdirSync(path.dirname(designMdPath), { recursive: true });
  fs.mkdirSync(path.dirname(tokensFilePath), { recursive: true });

  fs.copyFileSync(
    path.join(DEFAULT_REPO_ROOT, DEFAULT_DESIGN_MD_REL),
    designMdPath,
  );
  fs.copyFileSync(
    path.join(DEFAULT_REPO_ROOT, DEFAULT_TOKENS_FILE_REL),
    tokensFilePath,
  );

  return { repoRoot, designMdPath, tokensFilePath };
}

function createBufferStream(): CliOutputStream & { output(): string } {
  const chunks: string[] = [];

  return {
    write(chunk: string): boolean {
      chunks.push(chunk);

      return true;
    },
    output(): string {
      return chunks.join('');
    },
  };
}

function createGitDiffResult(
  overrides: Partial<GitDiffSpawnResult> = {},
): GitDiffSpawnResult {
  return {
    error: undefined,
    status: 1,
    signal: null,
    stdout: '',
    stderr: '',
    ...overrides,
  };
}

function mutatePrimaryColor(designMdPath: string): void {
  const originalDesignMd = fs.readFileSync(designMdPath, 'utf8');

  expect(originalDesignMd).toContain('#0f5132');

  fs.writeFileSync(
    designMdPath,
    originalDesignMd.replaceAll('#0f5132', '#123456'),
    'utf8',
  );
}

afterEach(() => {
  while (tempDirs.length > 0) {
    const dir = tempDirs.pop();

    if (dir) {
      // Node's fs.rmSync unlinks symlinks without traversing into their targets.
      fs.rmSync(dir, { recursive: true, force: true });
    }
  }
});

describe(
  'design-tokens sync helper',
  { timeout: SUBPROCESS_TEST_TIMEOUT_MS },
  () => {
    it('confirms committed src/styles/stitch-tokens.css matches .stitch/DESIGN.md', () => {
      expect(checkDesignTokensSync()).toEqual({ inSync: true });
    });

    it('reports mismatch with unified diff without modifying the CSS file', () => {
      const { designMdPath, tokensFilePath } = createTempWorkspace();
      const originalCss = fs.readFileSync(tokensFilePath, 'utf8');

      mutatePrimaryColor(designMdPath);

      const result = checkDesignTokensSync({ designMdPath, tokensFilePath });

      expect(result.inSync).toBe(false);

      if (result.inSync) {
        throw new Error('Expected checkDesignTokensSync to report mismatch');
      }

      expect(result.reason).toBe('mismatch');
      expect(result.diff).toContain('-  --color-primary: #0f5132;');
      expect(result.diff).toContain('+  --color-primary: #123456;');
      expect(fs.readFileSync(tokensFilePath, 'utf8')).toBe(originalCss);
    });

    it('reports missing when target stitch-tokens.css does not exist', () => {
      const { designMdPath, tokensFilePath } = createTempWorkspace();

      fs.unlinkSync(tokensFilePath);

      expect(checkDesignTokensSync({ designMdPath, tokensFilePath })).toEqual({
        inSync: false,
        reason: 'missing',
        diff: '',
      });
    });

    it('writes Prettier-formatted CSS and passes sync check afterwards', () => {
      const { designMdPath, tokensFilePath } = createTempWorkspace();

      mutatePrimaryColor(designMdPath);

      const written = writeDesignTokensCss({ designMdPath, tokensFilePath });

      expect(written).toContain("--font-display: 'Plus Jakarta Sans';");
      expect(written).toContain('--color-primary: #123456;');
      expect(fs.readFileSync(tokensFilePath, 'utf8')).toBe(written);
      expect(checkDesignTokensSync({ designMdPath, tokensFilePath })).toEqual({
        inSync: true,
      });
    });

    it('throws on missing DESIGN.md and preserves existing CSS output', () => {
      const { designMdPath, tokensFilePath } = createTempWorkspace();
      const originalCss = fs.readFileSync(tokensFilePath, 'utf8');
      const missingDesignMdPath = `${designMdPath}.missing`;

      expect(() =>
        writeDesignTokensCss({
          designMdPath: missingDesignMdPath,
          tokensFilePath,
        }),
      ).toThrow(/designmd export/);

      expect(fs.readFileSync(tokensFilePath, 'utf8')).toBe(originalCss);
    });

    it('throws on invalid DESIGN.md token syntax (designmd exit 1) and preserves existing CSS output', () => {
      const { designMdPath, tokensFilePath } = createTempWorkspace();
      const originalCss = fs.readFileSync(tokensFilePath, 'utf8');
      const originalDesignMd = fs.readFileSync(designMdPath, 'utf8');

      expect(originalDesignMd).toContain("primary: '#0f5132'");

      fs.writeFileSync(
        designMdPath,
        originalDesignMd.replace("primary: '#0f5132'", "'-invalid': '#0f5132'"),
        'utf8',
      );

      // @google/design.md (pinned at 0.5.0) rejects invalid CSS identifiers with exit code 1.
      expect(() =>
        writeDesignTokensCss({ designMdPath, tokensFilePath }),
      ).toThrow(/designmd export exited with code 1/);

      expect(fs.readFileSync(tokensFilePath, 'utf8')).toBe(originalCss);
    });

    it('rethrows non-ENOENT errors when reading tokensFilePath (e.g. EISDIR)', () => {
      const { dir, designMdPath } = createTempWorkspace();
      const directoryAsTokensPath = path.join(dir, 'tokens-dir');

      fs.mkdirSync(directoryAsTokensPath);

      let caughtError: unknown;

      try {
        checkDesignTokensSync({
          designMdPath,
          tokensFilePath: directoryAsTokensPath,
        });
      } catch (error: unknown) {
        caughtError = error;
      }

      expect(caughtError).toMatchObject({ code: 'EISDIR' });
    });

    it('creates missing parent directories in writeDesignTokensCss', () => {
      const { dir, designMdPath } = createTempWorkspace();
      const nestedTokensPath = path.join(
        dir,
        'nested',
        'deep',
        'stitch-tokens.css',
      );

      expect(fs.existsSync(path.dirname(nestedTokensPath))).toBe(false);

      const written = writeDesignTokensCss({
        designMdPath,
        tokensFilePath: nestedTokensPath,
      });

      expect(fs.existsSync(nestedTokensPath)).toBe(true);
      expect(fs.readFileSync(nestedTokensPath, 'utf8')).toBe(written);
      expect(
        checkDesignTokensSync({
          designMdPath,
          tokensFilePath: nestedTokensPath,
        }),
      ).toEqual({ inSync: true });
    });

    it('formats in-repo diff targets as relative paths', () => {
      const { repoRoot, designMdPath } = createFakeRepoWorkspace();

      mutatePrimaryColor(designMdPath);

      const result = checkDesignTokensSync({ repoRoot });

      expect(result.inSync).toBe(false);

      if (result.inSync) {
        throw new Error('Expected checkDesignTokensSync to report mismatch');
      }

      expect(result.reason).toBe('mismatch');
      expect(result.diff).toContain(`--- a/${DEFAULT_TOKENS_FILE_REL}`);
      expect(result.diff).not.toContain(`--- a${repoRoot}`);
    });

    it('resolves relative paths against repoRoot when process.cwd() differs from repoRoot', () => {
      const { repoRoot, designMdPath } = createFakeRepoWorkspace();
      const customDesignRel = path.join('custom', 'spec', 'DESIGN.md');
      const customTokensRel = path.join('generated', 'tokens', 'stitch.css');
      const customDesignAbs = path.join(repoRoot, customDesignRel);

      expect(path.resolve(process.cwd())).not.toBe(path.resolve(repoRoot));

      fs.mkdirSync(path.dirname(customDesignAbs), { recursive: true });
      fs.copyFileSync(designMdPath, customDesignAbs);

      const written = writeDesignTokensCss({
        repoRoot,
        designMdPath: customDesignRel,
        tokensFilePath: customTokensRel,
      });

      expect(
        fs.readFileSync(path.join(repoRoot, customTokensRel), 'utf8'),
      ).toBe(written);
      expect(fs.existsSync(path.join(process.cwd(), customTokensRel))).toBe(
        false,
      );
      expect(
        checkDesignTokensSync({
          repoRoot,
          designMdPath: customDesignRel,
          tokensFilePath: customTokensRel,
        }),
      ).toEqual({ inSync: true });
    });
  },
);

describe(
  'computeUnifiedDiff symlink and fallback handling',
  { timeout: SUBPROCESS_TEST_TIMEOUT_MS },
  () => {
    it('pins explicit a/ and b/ prefixes when invoking git diff', () => {
      const { tokensFilePath } = createTempWorkspace();
      let capturedArgs: readonly string[] = [];

      const diff = computeUnifiedDiff(
        DEFAULT_REPO_ROOT,
        tokensFilePath,
        '@theme {}\n',
        {
          runGitDiff: (args) => {
            capturedArgs = args;

            return createGitDiffResult({
              status: 1,
              stdout: 'diff --git a/x b/y\n',
            });
          },
        },
      );

      expect(diff).toBe('diff --git a/x b/y\n');
      expect(capturedArgs).toContain('--src-prefix=a/');
      expect(capturedArgs).toContain('--dst-prefix=b/');
    });

    it('resolves symlinked tokensFilePath inside repo to compare regular file contents instead of mode 120000', () => {
      const { repoRoot, designMdPath, tokensFilePath } =
        createFakeRepoWorkspace();
      const symlinkInRepo = path.join(repoRoot, 'src', 'styles', 'linked.css');

      fs.symlinkSync(tokensFilePath, symlinkInRepo, 'file');
      mutatePrimaryColor(designMdPath);

      const result = checkDesignTokensSync({
        repoRoot,
        designMdPath,
        tokensFilePath: symlinkInRepo,
      });

      expect(result.inSync).toBe(false);

      if (result.inSync) {
        throw new Error('Expected checkDesignTokensSync to report mismatch');
      }

      expect(result.reason).toBe('mismatch');
      expect(result.diff).not.toContain('120000');
      expect(result.diff).toContain(`--- a/${DEFAULT_TOKENS_FILE_REL}`);
      expect(result.diff).toContain('-  --color-primary: #0f5132;');
      expect(result.diff).toContain('+  --color-primary: #123456;');
    });

    it('resolves symlinked tokensFilePath pointing outside repo to its absolute target path', () => {
      const { repoRoot, designMdPath, tokensFilePath } =
        createFakeRepoWorkspace();
      const externalDir = createTempDir('rally-draw-external-target-');
      const externalTokensPath = path.join(externalDir, 'external-tokens.css');
      const symlinkInRepo = path.join(
        repoRoot,
        'src',
        'styles',
        'external-link.css',
      );

      fs.copyFileSync(tokensFilePath, externalTokensPath);
      fs.symlinkSync(externalTokensPath, symlinkInRepo, 'file');
      mutatePrimaryColor(designMdPath);

      const result = checkDesignTokensSync({
        repoRoot,
        designMdPath,
        tokensFilePath: symlinkInRepo,
      });

      expect(result.inSync).toBe(false);

      if (result.inSync) {
        throw new Error('Expected checkDesignTokensSync to report mismatch');
      }

      const resolvedExternal = fs.realpathSync(externalTokensPath);
      const normalizedExternal = resolvedExternal.split(path.sep).join('/');

      expect(result.diff).not.toContain('120000');
      expect(result.diff).toContain(normalizedExternal);
      expect(result.diff).toContain('-  --color-primary: #0f5132;');
      expect(result.diff).toContain('+  --color-primary: #123456;');
    });

    it('preserves relative diff headers when repoRoot itself is a symlink', () => {
      const { repoRoot, designMdPath } = createFakeRepoWorkspace();
      const linkParent = createTempDir('rally-draw-repo-link-');
      const linkedRepoRoot = path.join(linkParent, 'repo-symlink');

      fs.symlinkSync(repoRoot, linkedRepoRoot, 'junction');
      mutatePrimaryColor(designMdPath);

      const result = checkDesignTokensSync({ repoRoot: linkedRepoRoot });

      expect(result.inSync).toBe(false);

      if (result.inSync) {
        throw new Error('Expected checkDesignTokensSync to report mismatch');
      }

      expect(result.reason).toBe('mismatch');
      expect(result.diff).toContain(`--- a/${DEFAULT_TOKENS_FILE_REL}`);
      expect(result.diff).not.toContain(`--- a${repoRoot}`);
      expect(result.diff).not.toContain(`--- a${linkedRepoRoot}`);
    });

    it('falls back cleanly without throwing when actualFilePath does not exist', () => {
      const dir = createTempDir();
      const missingPath = path.join(dir, 'nonexistent-tokens.css');

      const diff = computeUnifiedDiff(
        DEFAULT_REPO_ROOT,
        missingPath,
        '@theme {}\n',
      );

      expect(diff).toMatch(/^\(Unable to generate unified diff.*\)$/);
      expect(diff).not.toContain('\n');
    });

    it('returns a concise diagnostic when git is unavailable (ENOENT)', () => {
      const { tokensFilePath } = createTempWorkspace();
      const enoentError: NodeJS.ErrnoException = new Error(
        'spawnSync git ENOENT',
      );

      enoentError.code = 'ENOENT';

      const diff = computeUnifiedDiff(
        DEFAULT_REPO_ROOT,
        tokensFilePath,
        '@theme {}\n',
        {
          runGitDiff: () => createGitDiffResult({ error: enoentError }),
        },
      );

      expect(diff).toContain('Unable to generate unified diff');
      expect(diff).toContain('ENOENT');
    });

    it('returns a concise diagnostic when git exceeds maxBuffer (ENOBUFS)', () => {
      const { tokensFilePath } = createTempWorkspace();
      const enobufsError: NodeJS.ErrnoException = new Error(
        'maxBuffer exceeded',
      );

      enobufsError.code = 'ENOBUFS';

      const diff = computeUnifiedDiff(
        DEFAULT_REPO_ROOT,
        tokensFilePath,
        '@theme {}\n',
        {
          runGitDiff: () => createGitDiffResult({ error: enobufsError }),
        },
      );

      expect(diff).toContain('Unable to generate unified diff');
      expect(diff).toContain('ENOBUFS');
      expect(diff).toContain('maxBuffer exceeded');
    });

    it('returns concise single-line diagnostics for unexpected exit statuses and multiline stderr', () => {
      const { tokensFilePath } = createTempWorkspace();
      const longFirstLine = `fatal: ${'x'.repeat(260)}`;

      const multilineStderr = computeUnifiedDiff(
        DEFAULT_REPO_ROOT,
        tokensFilePath,
        '@theme {}\n',
        {
          runGitDiff: () =>
            createGitDiffResult({
              status: 128,
              stderr: `\n${longFirstLine}\nsecond diagnostic line\n`,
            }),
        },
      );

      expect(multilineStderr).toContain('Unable to generate unified diff');
      expect(multilineStderr).toContain('code 128');
      expect(multilineStderr).toContain('...');
      expect(multilineStderr).not.toContain('\n');
      expect(multilineStderr).not.toContain('second diagnostic line');

      const withoutStderr = computeUnifiedDiff(
        DEFAULT_REPO_ROOT,
        tokensFilePath,
        '@theme {}\n',
        {
          runGitDiff: () => createGitDiffResult({ status: 2, stderr: '' }),
        },
      );

      expect(withoutStderr).toBe(
        '(Unable to generate unified diff: git diff exited with code 2)',
      );

      const zeroStatus = computeUnifiedDiff(
        DEFAULT_REPO_ROOT,
        tokensFilePath,
        '@theme {}\n',
        {
          runGitDiff: () => createGitDiffResult({ status: 0, stdout: '' }),
        },
      );

      expect(zeroStatus).toBe(
        '(Unable to generate unified diff: git diff reported no differences)',
      );

      const nullStatus = computeUnifiedDiff(
        DEFAULT_REPO_ROOT,
        tokensFilePath,
        '@theme {}\n',
        {
          runGitDiff: () =>
            createGitDiffResult({ status: null, signal: null, stderr: '' }),
        },
      );

      expect(nullStatus).toBe(
        '(Unable to generate unified diff: git diff exited with unknown status)',
      );
    });

    it('returns a concise diagnostic when git is terminated by a signal', () => {
      const { tokensFilePath } = createTempWorkspace();

      const diff = computeUnifiedDiff(
        DEFAULT_REPO_ROOT,
        tokensFilePath,
        '@theme {}\n',
        {
          runGitDiff: () =>
            createGitDiffResult({ status: null, signal: 'SIGTERM' }),
        },
      );

      expect(diff).toBe(
        '(Unable to generate unified diff: git diff terminated by signal SIGTERM)',
      );
    });

    it('returns a concise diagnostic when git exits 1 with empty stdout', () => {
      const { tokensFilePath } = createTempWorkspace();

      const withoutStderr = computeUnifiedDiff(
        DEFAULT_REPO_ROOT,
        tokensFilePath,
        '@theme {}\n',
        {
          runGitDiff: () =>
            createGitDiffResult({ status: 1, stdout: '', stderr: '' }),
        },
      );

      expect(withoutStderr).toBe(
        '(Unable to generate unified diff: git diff returned no output)',
      );

      const withStderr = computeUnifiedDiff(
        DEFAULT_REPO_ROOT,
        tokensFilePath,
        '@theme {}\n',
        {
          runGitDiff: () =>
            createGitDiffResult({
              status: 1,
              stdout: '',
              stderr: "error: Could not access '/missing/tokens.css'\nmore\n",
            }),
        },
      );

      expect(withStderr).toBe(
        "(Unable to generate unified diff: git diff returned no output: error: Could not access '/missing/tokens.css')",
      );
    });
  },
);

describe('design-tokens CLI', { timeout: SUBPROCESS_TEST_TIMEOUT_MS }, () => {
  it('runCli --check formats in-repo labels identically to default CLI output and absolute labels outside repo', () => {
    const { repoRoot } = createFakeRepoWorkspace();
    const inRepoStdout = createBufferStream();
    const inRepoStderr = createBufferStream();

    const inRepoExitCode = runCli(['--check'], {
      paths: { repoRoot },
      stdout: inRepoStdout,
      stderr: inRepoStderr,
    });

    expect(inRepoExitCode).toBe(0);
    expect(inRepoStdout.output()).toBe(
      `${DEFAULT_TOKENS_FILE_REL} is in sync with ${DEFAULT_DESIGN_MD_REL}.\n`,
    );
    expect(inRepoStderr.output()).toBe('');

    const { designMdPath, tokensFilePath } = createTempWorkspace();
    const externalStdout = createBufferStream();
    const externalStderr = createBufferStream();

    const externalExitCode = runCli(['--check'], {
      paths: { designMdPath, tokensFilePath },
      stdout: externalStdout,
      stderr: externalStderr,
    });

    expect(externalExitCode).toBe(0);
    expect(externalStdout.output()).toBe(
      `${tokensFilePath} is in sync with ${designMdPath}.\n`,
    );
    expect(externalStderr.output()).toBe('');
  });

  it('runCli --check reports mismatch with exit 1, unified diff, remediation hint, and empty stdout', () => {
    const { repoRoot, designMdPath, tokensFilePath } =
      createFakeRepoWorkspace();
    const originalCss = fs.readFileSync(tokensFilePath, 'utf8');
    const stdout = createBufferStream();
    const stderr = createBufferStream();

    mutatePrimaryColor(designMdPath);

    const exitCode = runCli(['--check'], {
      paths: { repoRoot },
      stdout,
      stderr,
    });

    expect(exitCode).toBe(1);
    expect(stdout.output()).toBe('');
    expect(
      stderr
        .output()
        .startsWith(
          `Error: ${DEFAULT_TOKENS_FILE_REL} is out of sync with ${DEFAULT_DESIGN_MD_REL}.\n\n`,
        ),
    ).toBe(true);
    expect(stderr.output()).toMatch(
      /^diff --git a\/src\/styles\/stitch-tokens\.css b\//m,
    );
    expect(stderr.output()).toContain('-  --color-primary: #0f5132;');
    expect(stderr.output()).toContain('+  --color-primary: #123456;');
    expect(
      stderr
        .output()
        .endsWith(
          `\n\nRun "pnpm design:export" to regenerate ${DEFAULT_TOKENS_FILE_REL}.\n`,
        ),
    ).toBe(true);
    expect(fs.readFileSync(tokensFilePath, 'utf8')).toBe(originalCss);
  });

  it('runCli --check surfaces fallback diagnostic on stderr when git diff fails', () => {
    const { repoRoot, designMdPath } = createFakeRepoWorkspace();
    const stdout = createBufferStream();
    const stderr = createBufferStream();
    const enoentError: NodeJS.ErrnoException = new Error(
      'spawnSync git ENOENT',
    );

    enoentError.code = 'ENOENT';
    mutatePrimaryColor(designMdPath);

    const exitCode = runCli(['--check'], {
      paths: { repoRoot },
      diffOptions: {
        runGitDiff: () => createGitDiffResult({ error: enoentError }),
      },
      stdout,
      stderr,
    });

    expect(exitCode).toBe(1);
    expect(stdout.output()).toBe('');
    expect(stderr.output()).toBe(
      `Error: ${DEFAULT_TOKENS_FILE_REL} is out of sync with ${DEFAULT_DESIGN_MD_REL}.\n\n` +
        `(Unable to generate unified diff: spawnSync git ENOENT)\n\n` +
        `Run "pnpm design:export" to regenerate ${DEFAULT_TOKENS_FILE_REL}.\n`,
    );
  });

  it('runCli --check reports missing CSS file with exit 1 and exact message on stderr', () => {
    const { repoRoot, tokensFilePath } = createFakeRepoWorkspace();
    const stdout = createBufferStream();
    const stderr = createBufferStream();

    fs.unlinkSync(tokensFilePath);

    const exitCode = runCli(['--check'], {
      paths: { repoRoot },
      stdout,
      stderr,
    });

    expect(exitCode).toBe(1);
    expect(stdout.output()).toBe('');
    expect(stderr.output()).toBe(
      `Error: ${DEFAULT_TOKENS_FILE_REL} does not exist.\n` +
        `Run "pnpm design:export" to generate it from ${DEFAULT_DESIGN_MD_REL}.\n`,
    );
  });

  it('runCli --write updates target CSS with exit 0 and exact label on stdout', () => {
    const { repoRoot, designMdPath, tokensFilePath } =
      createFakeRepoWorkspace();
    const stdout = createBufferStream();
    const stderr = createBufferStream();

    mutatePrimaryColor(designMdPath);

    const exitCode = runCli(['--write'], {
      paths: { repoRoot },
      stdout,
      stderr,
    });

    expect(exitCode).toBe(0);
    expect(stdout.output()).toBe(`Updated ${DEFAULT_TOKENS_FILE_REL}\n`);
    expect(stderr.output()).toBe('');
    expect(fs.readFileSync(tokensFilePath, 'utf8')).toContain(
      '--color-primary: #123456;',
    );
    expect(checkDesignTokensSync({ repoRoot })).toEqual({ inSync: true });
  });

  it('runCli rejects zero, invalid, and extra arguments with exit 2 and usage message', () => {
    const invalidArgLists: readonly (readonly string[])[] = [
      [],
      ['--invalid'],
      ['--check', '--extra'],
      ['--write', 'extra'],
    ];

    for (const args of invalidArgLists) {
      const stdout = createBufferStream();
      const stderr = createBufferStream();
      const exitCode = runCli(args, { stdout, stderr });

      expect(exitCode).toBe(2);
      expect(stdout.output()).toBe('');
      expect(stderr.output()).toBe(
        'Usage: node scripts/design-tokens.ts <--check|--write>\n',
      );
    }
  });

  it('runCli catches runtime errors and returns exit 1 with error message on stderr', () => {
    const { dir, designMdPath } = createTempWorkspace();
    const missingDesignMdPath = `${designMdPath}.missing`;
    const missingStdout = createBufferStream();
    const missingStderr = createBufferStream();

    const missingExitCode = runCli(['--check'], {
      paths: { designMdPath: missingDesignMdPath },
      stdout: missingStdout,
      stderr: missingStderr,
    });

    expect(missingExitCode).toBe(1);
    expect(missingStdout.output()).toBe('');
    expect(missingStderr.output()).toMatch(/^Error: .*designmd export/);

    const dirAsTokens = path.join(dir, 'tokens-dir');

    fs.mkdirSync(dirAsTokens);

    const eisdirStdout = createBufferStream();
    const eisdirStderr = createBufferStream();
    const eisdirExitCode = runCli(['--check'], {
      paths: { designMdPath, tokensFilePath: dirAsTokens },
      stdout: eisdirStdout,
      stderr: eisdirStderr,
    });

    expect(eisdirExitCode).toBe(1);
    expect(eisdirStdout.output()).toBe('');
    expect(eisdirStderr.output()).toMatch(/^Error: .*EISDIR/);
  });

  it('supports direct CLI --check execution from repoRoot', () => {
    const checkRun = spawnSync(
      process.execPath,
      ['scripts/design-tokens.ts', '--check'],
      { cwd: DEFAULT_REPO_ROOT, encoding: 'utf8' },
    );

    expect(checkRun.status).toBe(0);
    expect(checkRun.stdout).toBe(
      `${DEFAULT_TOKENS_FILE_REL} is in sync with ${DEFAULT_DESIGN_MD_REL}.\n`,
    );
    expect(checkRun.stderr).toBe('');
  });

  it('supports direct CLI --check execution from an alternate cwd', () => {
    const scriptPath = path.join(
      DEFAULT_REPO_ROOT,
      'scripts',
      'design-tokens.ts',
    );
    const alternateCwd = createTempDir('rally-draw-alt-cwd-');

    const altCwdCheckRun = spawnSync(
      process.execPath,
      [scriptPath, '--check'],
      { cwd: alternateCwd, encoding: 'utf8' },
    );

    expect(altCwdCheckRun.status).toBe(0);
    expect(altCwdCheckRun.stdout).toBe(
      `${DEFAULT_TOKENS_FILE_REL} is in sync with ${DEFAULT_DESIGN_MD_REL}.\n`,
    );
    expect(altCwdCheckRun.stderr).toBe('');
  });

  it('rejects missing, invalid, and extra arguments during direct CLI execution', () => {
    for (const args of [[], ['--invalid'], ['--check', '--extra']]) {
      const invalidRun = spawnSync(
        process.execPath,
        ['scripts/design-tokens.ts', ...args],
        { cwd: DEFAULT_REPO_ROOT, encoding: 'utf8' },
      );

      expect(invalidRun.status).toBe(2);
      expect(invalidRun.stdout).toBe('');
      expect(invalidRun.stderr).toBe(
        'Usage: node scripts/design-tokens.ts <--check|--write>\n',
      );
    }
  });
});
