// @vitest-environment node

import fs from 'node:fs';
import path from 'node:path';
import { ESLint } from 'eslint';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';

const REPO_ROOT = path.resolve(import.meta.dirname, '../..');
const DOMAIN_SOURCE_FILE = path.join(REPO_ROOT, 'src/domain/scheduler.ts');
const DOMAIN_TEST_FILE = path.join(
  REPO_ROOT,
  'src/domain/__tests__/scheduler.test.ts',
);

const BOUNDARY_RULE_IDS = new Set([
  'no-restricted-imports',
  'no-restricted-syntax',
  'import-x/no-restricted-paths',
]);

// Update if a genuinely UI- and framework-agnostic runtime library is ever added to package.json.
const ALLOWED_DOMAIN_RUNTIME_DEPENDENCIES = new Set<string>();

const TEST_TIMEOUT_MS = 30_000;

const eslint = new ESLint({ cwd: REPO_ROOT });

async function lintBoundaryRules(
  code: string,
  filePath: string = DOMAIN_SOURCE_FILE,
) {
  const [result] = await eslint.lintText(code, { filePath });

  if (!result) {
    throw new Error(`Expected ESLint to return a result for ${filePath}`);
  }

  return result.messages.filter(
    (message) =>
      message.ruleId !== null && BOUNDARY_RULE_IDS.has(message.ruleId),
  );
}

function readPackageDependencies(): string[] {
  const raw = fs.readFileSync(path.join(REPO_ROOT, 'package.json'), 'utf8');
  const parsed = JSON.parse(raw) as { dependencies?: Record<string, string> };

  return Object.keys(parsed.dependencies ?? {});
}

describe('eslint.config.js domainBoundaryConfig', () => {
  beforeAll(async () => {
    // Under CI=true, typescript-eslint defaults to single-run mode, which reads
    // files from disk instead of honoring eslint.lintText() in-memory buffers.
    vi.stubEnv('TSESTREE_SINGLE_RUN', 'false');

    // Prime the TypeScript project program once so per-test timings stay predictable in CI.
    await lintBoundaryRules('export {};\n', DOMAIN_SOURCE_FILE);
  }, TEST_TIMEOUT_MS);

  afterAll(() => {
    vi.unstubAllEnvs();
  });

  it(
    'blocks static imports and re-exports of all UI, styling, router, and state dependencies',
    async () => {
      const packageDeps = readPackageDependencies().filter(
        (dep) => !ALLOWED_DOMAIN_RUNTIME_DEPENDENCIES.has(dep),
      );
      const restrictedPackages = Array.from(
        new Set([...packageDeps, 'react-dom/client', 'zustand/middleware']),
      );

      const importLines = restrictedPackages.map((pkg) => `import '${pkg}';`);
      const importMessages = await lintBoundaryRules(
        `${importLines.join('\n')}\n`,
        DOMAIN_SOURCE_FILE,
      );

      for (const [index, pkg] of restrictedPackages.entries()) {
        const lineRules = importMessages
          .filter((message) => message.line === index + 1)
          .map((message) => message.ruleId);

        expect(
          lineRules,
          `expected static import of "${pkg}" to be blocked`,
        ).toContain('no-restricted-imports');
      }

      const reExportLines = restrictedPackages.map(
        (pkg) => `export * from '${pkg}';`,
      );
      const reExportMessages = await lintBoundaryRules(
        `${reExportLines.join('\n')}\n`,
        DOMAIN_SOURCE_FILE,
      );

      for (const [index, pkg] of restrictedPackages.entries()) {
        const lineRules = reExportMessages
          .filter((message) => message.line === index + 1)
          .map((message) => message.ruleId);

        expect(
          lineRules,
          `expected re-export of "${pkg}" to be blocked`,
        ).toContain('no-restricted-imports');
      }

      // Dot in qrcode.react must be escaped so unrelated names do not false-positive.
      const nonMatchingMessages = await lintBoundaryRules(
        `import 'qrcodeXreact';\n`,
        DOMAIN_SOURCE_FILE,
      );

      expect(
        nonMatchingMessages.map((message) => message.ruleId),
      ).not.toContain('no-restricted-imports');
    },
    TEST_TIMEOUT_MS,
  );

  it(
    'blocks dynamic import(), template literal import(), and TSImportType for restricted packages and aliases',
    async () => {
      const restrictedSpecifiers = [
        'react',
        'react-dom/client',
        'react-router',
        'zustand',
        '@radix-ui/react-dialog',
        'lucide-react',
        'qrcode.react',
        'clsx',
        'tailwind-merge',
        '@/state/sessionStore',
        '@/domain/../state/sessionStore',
      ];

      const dynamicLiteralLines = restrictedSpecifiers.map(
        (specifier, index) =>
          `export const load${String(index)} = () => import('${specifier}');`,
      );
      const dynamicLiteralMessages = await lintBoundaryRules(
        `${dynamicLiteralLines.join('\n')}\n`,
        DOMAIN_SOURCE_FILE,
      );

      for (const [index, specifier] of restrictedSpecifiers.entries()) {
        const lineRules = dynamicLiteralMessages
          .filter((message) => message.line === index + 1)
          .map((message) => message.ruleId);

        expect(
          lineRules,
          `expected dynamic import('${specifier}') to be blocked`,
        ).toContain('no-restricted-syntax');
      }

      const dynamicTemplateLines = restrictedSpecifiers.map(
        (specifier, index) =>
          `export const load${String(index)} = () => import(\`${specifier}\`);`,
      );
      const dynamicTemplateMessages = await lintBoundaryRules(
        `${dynamicTemplateLines.join('\n')}\n`,
        DOMAIN_SOURCE_FILE,
      );

      for (const [index, specifier] of restrictedSpecifiers.entries()) {
        const lineRules = dynamicTemplateMessages
          .filter((message) => message.line === index + 1)
          .map((message) => message.ruleId);

        expect(
          lineRules,
          `expected dynamic import(\`${specifier}\`) to be blocked`,
        ).toContain('no-restricted-syntax');
      }

      const tsImportTypeLines = restrictedSpecifiers.map(
        (specifier, index) =>
          `export type T${String(index)} = import('${specifier}');`,
      );
      const tsImportTypeMessages = await lintBoundaryRules(
        `${tsImportTypeLines.join('\n')}\n`,
        DOMAIN_SOURCE_FILE,
      );

      for (const [index, specifier] of restrictedSpecifiers.entries()) {
        const lineRules = tsImportTypeMessages
          .filter((message) => message.line === index + 1)
          .map((message) => message.ruleId);

        expect(
          lineRules,
          `expected TSImportType import('${specifier}') to be blocked`,
        ).toContain('no-restricted-syntax');
      }
    },
    TEST_TIMEOUT_MS,
  );

  it(
    'blocks static and dynamic relative imports escaping src/domain into upper layers, e2e, scripts, or repo root without duplicate zone errors',
    async () => {
      const escapedPaths = [
        '../../package.json',
        '../../vite.config',
        '../../vite.config.ts',
        '../../scripts/design-tokens',
        '../../e2e/rally-draw.spec',
        '../state/sessionStore',
        '../../src/state/sessionStore',
      ];

      const staticLines = escapedPaths.map(
        (escapedPath) => `import '${escapedPath}';`,
      );
      const staticMessages = await lintBoundaryRules(
        `${staticLines.join('\n')}\n`,
        DOMAIN_SOURCE_FILE,
      );

      for (const [index, escapedPath] of escapedPaths.entries()) {
        const linePathErrors = staticMessages.filter(
          (message) =>
            message.line === index + 1 &&
            message.ruleId === 'import-x/no-restricted-paths',
        );

        expect(
          linePathErrors,
          `expected static import '${escapedPath}' to trigger exactly one restricted-path error`,
        ).toHaveLength(1);
      }

      const dynamicLines = escapedPaths.map(
        (escapedPath, index) =>
          `export const load${String(index)} = () => import('${escapedPath}');`,
      );
      const dynamicMessages = await lintBoundaryRules(
        `${dynamicLines.join('\n')}\n`,
        DOMAIN_SOURCE_FILE,
      );

      for (const [index, escapedPath] of escapedPaths.entries()) {
        const linePathErrors = dynamicMessages.filter(
          (message) =>
            message.line === index + 1 &&
            message.ruleId === 'import-x/no-restricted-paths',
        );

        expect(
          linePathErrors,
          `expected dynamic import('${escapedPath}') to trigger exactly one restricted-path error`,
        ).toHaveLength(1);
      }
    },
    TEST_TIMEOUT_MS,
  );

  it(
    'allows intra-domain imports (including repo-root round-trips), @/domain alias, and node_modules packages',
    async () => {
      const allowedSourceSnippet = [
        `import type { Player } from './types';`,
        `import { mulberry32 } from '@/domain';`,
        `import { shuffleWithRng } from '../../src/domain/prng';`,
        `export type P = Player;`,
        `export const rng = mulberry32(1);`,
        `export const shuffle = shuffleWithRng;`,
        `export const loadTypes = () => import('./types');`,
        `export const loadDomain = () => import('@/domain');`,
        `export const loadPrng = () => import('../../src/domain/prng');`,
        '',
      ].join('\n');

      const sourceMessages = await lintBoundaryRules(
        allowedSourceSnippet,
        DOMAIN_SOURCE_FILE,
      );

      expect(sourceMessages).toEqual([]);

      const allowedTestSnippet = [
        `import { describe, expect, it } from 'vitest';`,
        `import { generateSchedule } from '../scheduler';`,
        `export { describe, expect, generateSchedule, it };`,
        `export const loadVitest = () => import('vitest');`,
        '',
      ].join('\n');

      const testMessages = await lintBoundaryRules(
        allowedTestSnippet,
        DOMAIN_TEST_FILE,
      );

      expect(testMessages).toEqual([]);
    },
    TEST_TIMEOUT_MS,
  );

  it(
    'enforces domain boundaries across all production files in src/domain including nested subdirectories',
    async () => {
      const domainRoot = path.join(REPO_ROOT, 'src/domain');
      const collectDomainProductionFiles = (dir: string): string[] => {
        const entries = fs.readdirSync(dir, { withFileTypes: true });
        const collected: string[] = [];

        for (const entry of entries) {
          if (entry.name === '__tests__') {
            continue;
          }

          const fullPath = path.join(dir, entry.name);

          if (entry.isDirectory()) {
            collected.push(...collectDomainProductionFiles(fullPath));
          } else if (
            entry.isFile() &&
            /\.[jt]sx?$/.test(entry.name) &&
            !/\.(?:test|spec)\.[jt]sx?$/.test(entry.name)
          ) {
            collected.push(fullPath);
          }
        }

        return collected.sort();
      };

      const domainFiles = collectDomainProductionFiles(domainRoot);
      const nestedSchedulerFiles = domainFiles.filter((filePath) =>
        filePath.startsWith(path.join(domainRoot, 'scheduler') + path.sep),
      );

      expect(nestedSchedulerFiles.length).toBeGreaterThan(0);

      for (const filePath of domainFiles) {
        const probeMessages = await lintBoundaryRules(
          `import 'react';\nimport '@/state/sessionStore';\n`,
          filePath,
        );

        expect(
          probeMessages
            .filter((message) => message.line === 1)
            .map((message) => message.ruleId),
          `expected restricted package import to be blocked in ${path.relative(REPO_ROOT, filePath)}`,
        ).toContain('no-restricted-imports');
        expect(
          probeMessages
            .filter((message) => message.line === 2)
            .map((message) => message.ruleId),
          `expected restricted @/ alias import to be blocked in ${path.relative(REPO_ROOT, filePath)}`,
        ).toContain('no-restricted-imports');
      }

      const nestedDomainFile = path.join(domainRoot, 'scheduler', 'history.ts');
      const nestedEscapedPaths = [
        '../../../package.json',
        '../../../vite.config',
        '../../../scripts/design-tokens',
        '../../../e2e/rally-draw.spec',
        '../../state/sessionStore',
        '../../../src/state/sessionStore',
      ];

      const nestedStaticMessages = await lintBoundaryRules(
        `${nestedEscapedPaths.map((p) => `import '${p}';`).join('\n')}\n`,
        nestedDomainFile,
      );

      for (const [index, escapedPath] of nestedEscapedPaths.entries()) {
        const linePathErrors = nestedStaticMessages.filter(
          (message) =>
            message.line === index + 1 &&
            message.ruleId === 'import-x/no-restricted-paths',
        );

        expect(
          linePathErrors,
          `expected nested static import '${escapedPath}' to trigger exactly one restricted-path error`,
        ).toHaveLength(1);
      }

      const nestedDynamicMessages = await lintBoundaryRules(
        [
          `export const loadZustand = () => import('zustand');`,
          `export const loadTemplate = () => import(\`zustand\`);`,
          `export type TZustand = import('zustand');`,
          `export const loadEscapedAlias = () => import('@/domain/scheduler/../../state/sessionStore');`,
          `export const loadEscapedRel = () => import('../../state/sessionStore');`,
          '',
        ].join('\n'),
        nestedDomainFile,
      );

      for (const lineNumber of [1, 2, 3, 4]) {
        expect(
          nestedDynamicMessages
            .filter((message) => message.line === lineNumber)
            .map((message) => message.ruleId),
          `expected nested line ${String(lineNumber)} to trigger no-restricted-syntax`,
        ).toContain('no-restricted-syntax');
      }

      expect(
        nestedDynamicMessages.filter(
          (message) =>
            message.line === 5 &&
            message.ruleId === 'import-x/no-restricted-paths',
        ),
      ).toHaveLength(1);

      const nestedAllowedMessages = await lintBoundaryRules(
        [
          `import type { Player } from '../types';`,
          `import type { DenseHistory } from './types';`,
          `import { mulberry32 } from '@/domain';`,
          `export type P = [Player, DenseHistory];`,
          `export const rng = mulberry32(1);`,
          '',
        ].join('\n'),
        nestedDomainFile,
      );

      expect(nestedAllowedMessages).toEqual([]);
    },
    TEST_TIMEOUT_MS,
  );
});

describe('eslint.config.js tooling and config coverage', () => {
  beforeAll(() => {
    vi.stubEnv('TSESTREE_SINGLE_RUN', 'false');
  });

  afterAll(() => {
    vi.unstubAllEnvs();
  });

  it(
    'includes .stitch/sync-stitch.mjs and root config files while ignoring .stitch/designs snapshots',
    async () => {
      const includedTargets = [
        '.stitch/sync-stitch.mjs',
        'eslint.config.js',
        'prettier.config.js',
        'vite.config.ts',
        'vitest.config.ts',
        'playwright.config.ts',
      ];

      for (const relPath of includedTargets) {
        expect(
          await eslint.isPathIgnored(path.join(REPO_ROOT, relPath)),
          `expected ${relPath} to be linted`,
        ).toBe(false);
      }

      expect(
        await eslint.isPathIgnored(
          path.join(REPO_ROOT, '.stitch/designs/setup.js'),
        ),
      ).toBe(true);
    },
    TEST_TIMEOUT_MS,
  );

  it(
    'enforces Node ESM rules on .stitch/sync-stitch.mjs without requiring tsconfig membership',
    async () => {
      const stitchScriptPath = path.join(REPO_ROOT, '.stitch/sync-stitch.mjs');
      const [validResult] = await eslint.lintText(
        `import path from 'node:path';\n\nexport const cwd = path.resolve(process.cwd());\n`,
        { filePath: stitchScriptPath },
      );

      expect(validResult?.messages ?? []).toEqual([]);

      const [invalidResult] = await eslint.lintText(
        [
          `import './helper';`,
          `export function parse(text) {`,
          `  try {`,
          `    return JSON.parse(text);`,
          `  } catch (error) {`,
          `    throw new Error(String(error));`,
          `  }`,
          `}`,
          '',
        ].join('\n'),
        { filePath: stitchScriptPath },
      );
      const ruleIds = (invalidResult?.messages ?? []).map(
        (message) => message.ruleId,
      );

      expect(ruleIds).toContain('import-x/extensions');
      expect(ruleIds).toContain('preserve-caught-error');
    },
    TEST_TIMEOUT_MS,
  );
});
