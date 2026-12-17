// @vitest-environment node

import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import {
  checkDesignTokensSync,
  DEFAULT_DESIGN_MD_REL,
  DEFAULT_REPO_ROOT,
  DEFAULT_TOKENS_FILE_REL,
  writeDesignTokensCss,
} from '../design-tokens';

const tempDirs: string[] = [];

function createTempWorkspace(): {
  designMdPath: string;
  tokensFilePath: string;
} {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'rally-draw-tokens-test-'));

  tempDirs.push(dir);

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

  return { designMdPath, tokensFilePath };
}

afterEach(() => {
  while (tempDirs.length > 0) {
    const dir = tempDirs.pop();

    if (dir) {
      fs.rmSync(dir, { recursive: true, force: true });
    }
  }
});

describe('design-tokens sync helper', () => {
  it('confirms committed src/styles/stitch-tokens.css matches .stitch/DESIGN.md', () => {
    expect(checkDesignTokensSync()).toEqual({ inSync: true });
  });

  it('reports mismatch with unified diff without modifying the CSS file', () => {
    const { designMdPath, tokensFilePath } = createTempWorkspace();
    const originalCss = fs.readFileSync(tokensFilePath, 'utf8');
    const originalDesignMd = fs.readFileSync(designMdPath, 'utf8');

    expect(originalDesignMd).toContain('#0f5132');

    fs.writeFileSync(
      designMdPath,
      originalDesignMd.replaceAll('#0f5132', '#123456'),
      'utf8',
    );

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
    const originalDesignMd = fs.readFileSync(designMdPath, 'utf8');

    expect(originalDesignMd).toContain('#0f5132');

    fs.writeFileSync(
      designMdPath,
      originalDesignMd.replaceAll('#0f5132', '#123456'),
      'utf8',
    );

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

  it('supports CLI --check and rejects invalid flags with exit code 2', () => {
    const checkRun = spawnSync(
      process.execPath,
      ['scripts/design-tokens.ts', '--check'],
      { cwd: DEFAULT_REPO_ROOT, encoding: 'utf8' },
    );

    expect(checkRun.status).toBe(0);
    expect(checkRun.stdout).toContain('is in sync with');

    const invalidRun = spawnSync(
      process.execPath,
      ['scripts/design-tokens.ts', '--invalid'],
      { cwd: DEFAULT_REPO_ROOT, encoding: 'utf8' },
    );

    expect(invalidRun.status).toBe(2);
    expect(invalidRun.stderr).toContain('Usage:');
  });
});
