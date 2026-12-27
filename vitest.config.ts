import path from 'node:path';
import babel, { type RolldownBabelPreset } from '@rolldown/plugin-babel';
import react, { reactCompilerPreset } from '@vitejs/plugin-react';
import { configDefaults, defineConfig } from 'vitest/config';

type PresetIdFilter = NonNullable<
  RolldownBabelPreset['rolldown']['filter']
>['id'];
type ExcludePattern = string | RegExp;

const REPO_ROOT = path.resolve(import.meta.dirname);

function escapeRegExp(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function toCrossPlatformPathPattern(dirPath: string): string {
  return dirPath
    .replace(/[/\\]+$/, '')
    .split(/[/\\]/)
    .map((segment, index) => {
      if (index === 0 && /^[A-Za-z]:$/.test(segment)) {
        const driveLetter = segment.charAt(0);

        return `[${driveLetter.toUpperCase()}${driveLetter.toLowerCase()}]:`;
      }

      return escapeRegExp(segment);
    })
    .join('[/\\\\]');
}

function normalizePatternList(
  value: ExcludePattern | readonly ExcludePattern[] | undefined,
): ExcludePattern[] {
  if (value == null) {
    return [];
  }

  return typeof value === 'string' || value instanceof RegExp
    ? [value]
    : [...value];
}

export function createVitestCompilerExclude(
  repoRoot: string = REPO_ROOT,
): RegExp[] {
  const repoRootPattern = toCrossPlatformPathPattern(repoRoot);

  return [
    // Pure TypeScript modules under src/ (no React components or hooks); skipping
    // Babel keeps domain/state unit suites fast. Update if React hooks are added
    // under these paths.
    new RegExp(
      `^${repoRootPattern}[/\\\\]src[/\\\\](?:domain|state|shared[/\\\\]lib|test)[/\\\\]`,
    ),
    // Node-only repo tooling scripts (e.g. scripts/design-tokens.ts); uppercase
    // identifiers would otherwise match reactCompilerPreset()'s default code filter.
    new RegExp(`^${repoRootPattern}[/\\\\]scripts[/\\\\]`),
    // Compile production components under test rather than test spec harnesses.
    new RegExp(`^${repoRootPattern}[/\\\\](?:[^?]+[/\\\\])?__tests__[/\\\\]`),
    /\.(?:test|spec)\.[cm]?[jt]sx?(?:$|\?)/,
  ];
}

export function mergeIdFilterExclude(
  existingIdFilter: PresetIdFilter,
  extraExclude: readonly ExcludePattern[],
): NonNullable<PresetIdFilter> {
  if (existingIdFilter == null) {
    return { exclude: [...extraExclude] };
  }

  if (
    typeof existingIdFilter === 'string' ||
    existingIdFilter instanceof RegExp
  ) {
    return {
      include: existingIdFilter,
      exclude: [...extraExclude],
    };
  }

  if (Array.isArray(existingIdFilter)) {
    return {
      include: [...existingIdFilter],
      exclude: [...extraExclude],
    };
  }

  return {
    ...existingIdFilter,
    exclude: [
      ...normalizePatternList(existingIdFilter.exclude),
      ...extraExclude,
    ],
  };
}

/**
 * Wraps `reactCompilerPreset()` with Vitest-only exclusions on
 * `preset.rolldown.filter.id.exclude` instead of top-level `babel({ exclude })`.
 *
 * `@rolldown/plugin-babel` replaces its built-in `DEFAULT_EXCLUDE`
 * (`node_modules` and `\0rolldown/runtime.js`) when top-level `exclude` is set,
 * whereas preset-level `filter.id.exclude` concatenates with `DEFAULT_EXCLUDE`.
 * Any upstream `preset.rolldown.filter.id` patterns are merged defensively.
 */
export function createVitestReactCompilerPreset(
  basePreset: RolldownBabelPreset = reactCompilerPreset(),
  repoRoot: string = REPO_ROOT,
): RolldownBabelPreset {
  const vitestExclude = createVitestCompilerExclude(repoRoot);

  return {
    ...basePreset,
    rolldown: {
      ...basePreset.rolldown,
      filter: {
        ...basePreset.rolldown.filter,
        id: mergeIdFilterExclude(basePreset.rolldown.filter?.id, vitestExclude),
      },
    },
  };
}

export default defineConfig({
  plugins: [
    react(),
    babel({
      presets: [createVitestReactCompilerPreset()],
    }),
  ],
  test: {
    environment: 'jsdom',
    setupFiles: ['./src/test/setup.ts'],
    exclude: [...configDefaults.exclude, 'node_modules', 'dist', 'e2e/**'],
    coverage: {
      provider: 'v8',
      reporter: ['text', 'lcov'],
      reportsDirectory: './coverage',
      include: ['src/**/*.{ts,tsx}'],
      exclude: [
        'src/**/__tests__/**',
        'src/**/*.{test,spec}.{ts,tsx}',
        'src/test/**',
        'src/main.tsx',
        'src/**/*.d.ts',
      ],
    },
  },
  resolve: {
    alias: {
      '@': path.resolve(import.meta.dirname, './src'),
    },
  },
});
