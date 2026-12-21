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
});
