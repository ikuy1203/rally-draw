// @vitest-environment node

import path from 'node:path';
import type { RolldownBabelPreset } from '@rolldown/plugin-babel';
import type { ResolvedConfig } from 'vite';
import { describe, expect, it } from 'vitest';
import vitestConfig, {
  createVitestCompilerExclude,
  createVitestReactCompilerPreset,
  mergeIdFilterExclude,
} from '../../vitest.config';

const REPO_ROOT = path.resolve(import.meta.dirname, '../..');

type Pattern = string | RegExp;

interface ResolvedTransformFilter {
  readonly idInclude: readonly Pattern[];
  readonly idExclude: readonly Pattern[];
  readonly code: unknown;
}

function isPattern(value: unknown): value is Pattern {
  return typeof value === 'string' || value instanceof RegExp;
}

function toPatternArray(value: unknown, label: string): Pattern[] {
  if (value === undefined) {
    return [];
  }

  if (isPattern(value)) {
    return [value];
  }

  if (Array.isArray(value) && value.every(isPattern)) {
    return value;
  }

  throw new Error(`Expected ${label} to be a string, RegExp, or array thereof`);
}

function matchesAny(patterns: readonly Pattern[], target: string): boolean {
  return patterns.some((pattern) => {
    if (pattern instanceof RegExp) {
      return pattern.test(target);
    }

    // Rolldown/Vite evaluate string id patterns as picomatch globs, not substrings.
    throw new Error(
      `Unexpected string id filter pattern "${pattern}"; update matchesAny to use glob matching`,
    );
  });
}

async function flattenPluginOptions(plugins: unknown): Promise<unknown[]> {
  const resolved = await plugins;

  if (Array.isArray(resolved)) {
    const nested = await Promise.all(
      resolved.map((entry) => flattenPluginOptions(entry)),
    );

    return nested.flat();
  }

  return resolved == null ? [] : [resolved];
}

async function resolveVitestBabelTransformFilter(): Promise<ResolvedTransformFilter> {
  const plugins = await flattenPluginOptions(vitestConfig.plugins);
  const plugin = plugins.find(
    (entry): entry is Record<string, unknown> =>
      typeof entry === 'object' &&
      entry !== null &&
      'name' in entry &&
      entry.name === '@rolldown/plugin-babel',
  );

  if (!plugin) {
    throw new Error(
      'Expected vitest.config.ts plugins to include @rolldown/plugin-babel',
    );
  }

  if (typeof plugin.configResolved !== 'function') {
    throw new Error('Expected babel plugin to expose configResolved hook');
  }

  const configResolved = plugin.configResolved as (
    this: Record<string, unknown>,
    config: ResolvedConfig,
  ) => void;

  configResolved.call(plugin, {} as ResolvedConfig);

  if (
    typeof plugin.transform !== 'object' ||
    plugin.transform === null ||
    !('filter' in plugin.transform) ||
    typeof plugin.transform.filter !== 'object' ||
    plugin.transform.filter === null
  ) {
    throw new Error('Expected babel plugin to populate transform.filter');
  }

  const filter = plugin.transform.filter as {
    readonly id?: unknown;
    readonly code?: unknown;
  };

  if (typeof filter.id !== 'object' || filter.id === null) {
    throw new Error('Expected transform.filter.id to be an object');
  }

  const idFilter = filter.id as {
    readonly include?: unknown;
    readonly exclude?: unknown;
  };

  return {
    idInclude: toPatternArray(idFilter.include, 'transform.filter.id.include'),
    idExclude: toPatternArray(idFilter.exclude, 'transform.filter.id.exclude'),
    code: filter.code,
  };
}

describe('vitest.config.ts React Compiler preset filter', () => {
  it('preserves @rolldown/plugin-babel defaults and excludes repo-local pure TS, scripts, and tests', async () => {
    const filter = await resolveVitestBabelTransformFilter();

    expect(filter.idInclude.length).toBeGreaterThan(0);
    expect(filter.code).toBeDefined();

    // DEFAULT_EXCLUDE from @rolldown/plugin-babel must remain intact.
    expect(
      matchesAny(
        filter.idExclude,
        path.join(REPO_ROOT, 'node_modules/react/index.js'),
      ),
    ).toBe(true);
    expect(matchesAny(filter.idExclude, '\0rolldown/runtime.js')).toBe(true);

    // DEFAULT_INCLUDE must still match production source files.
    expect(
      matchesAny(
        filter.idInclude,
        path.join(REPO_ROOT, 'src/shared/ui/BottomSheet.tsx'),
      ),
    ).toBe(true);

    const excludedPaths = [
      'src/domain/scheduler.ts',
      'src/domain/scheduler/history.ts',
      'src/state/sessionStore.ts',
      'src/state/session/persistence.ts',
      'src/state/urlCodec/decode.ts',
      'src/shared/lib/cn.ts',
      'src/test/setup.ts',
      'scripts/design-tokens.ts',
      'src/shared/ui/__tests__/BottomSheet.test.tsx',
      'src/features/match/__tests__/fixtures.ts',
      'src/features/match/MatchPage.spec.ts?v=1',
    ];

    for (const relPath of excludedPaths) {
      expect(
        matchesAny(filter.idExclude, path.join(REPO_ROOT, relPath)),
        `expected ${relPath} to be excluded`,
      ).toBe(true);
    }

    const includedPaths = [
      'src/shared/ui/BottomSheet.tsx',
      'src/shared/ui/BottomSheet.tsx?from=/__tests__/foo',
      'src/features/match/MatchMenuSheet.tsx',
      'src/app/AppShell.tsx',
      'src/shared/library/Foo.tsx',
      'scripts-other/Foo.tsx',
    ];

    for (const relPath of includedPaths) {
      expect(
        matchesAny(filter.idExclude, path.join(REPO_ROOT, relPath)),
        `expected ${relPath} not to be excluded`,
      ).toBe(false);
    }
  });

  it('anchors exclusions to repo root across adversarial clone paths and Windows separators', () => {
    const posixRoots = [
      '/src/test/rally-draw',
      '/src/domain/rally-draw',
      '/src/state/rally-draw',
      '/src/shared/lib/rally-draw',
      '/scripts/rally-draw',
      '/__tests__/rally-draw',
    ];

    for (const root of posixRoots) {
      const excludes = createVitestCompilerExclude(root);

      expect(
        matchesAny(excludes, `${root}/src/shared/ui/BottomSheet.tsx`),
        `expected BottomSheet.tsx under ${root} to stay included`,
      ).toBe(false);
      expect(
        matchesAny(excludes, `${root}/src/features/match/MatchMenuSheet.tsx`),
        `expected MatchMenuSheet.tsx under ${root} to stay included`,
      ).toBe(false);

      for (const excludedRel of [
        'src/domain/scheduler.ts',
        'src/domain/scheduler/history.ts',
        'src/state/sessionStore.ts',
        'src/state/session/persistence.ts',
        'src/state/urlCodec/decode.ts',
        'src/shared/lib/cn.ts',
        'src/test/setup.ts',
        'scripts/design-tokens.ts',
        'src/shared/ui/__tests__/helper.ts',
        '__tests__/helper.ts',
      ]) {
        expect(
          matchesAny(excludes, `${root}/${excludedRel}`),
          `expected ${excludedRel} under ${root} to be excluded`,
        ).toBe(true);
      }
    }

    const windowsRoot = 'C:\\work (1)\\src\\test\\rally.draw+v2';
    const windowsExcludes = createVitestCompilerExclude(windowsRoot);

    for (const sep of ['\\', '/']) {
      const normalizedRoot = windowsRoot.replaceAll('\\', sep);

      expect(
        matchesAny(
          windowsExcludes,
          `${normalizedRoot}${sep}src${sep}shared${sep}ui${sep}BottomSheet.tsx`,
        ),
      ).toBe(false);
      expect(
        matchesAny(
          windowsExcludes,
          `${normalizedRoot}${sep}src${sep}features${sep}match${sep}MatchMenuSheet.tsx`,
        ),
      ).toBe(false);
      expect(
        matchesAny(
          windowsExcludes,
          `${normalizedRoot}${sep}src${sep}domain${sep}scheduler.ts`,
        ),
      ).toBe(true);
      expect(
        matchesAny(
          windowsExcludes,
          `${normalizedRoot}${sep}src${sep}domain${sep}scheduler${sep}history.ts`,
        ),
      ).toBe(true);
      expect(
        matchesAny(
          windowsExcludes,
          `${normalizedRoot}${sep}src${sep}state${sep}session${sep}persistence.ts`,
        ),
      ).toBe(true);
      expect(
        matchesAny(
          windowsExcludes,
          `${normalizedRoot}${sep}scripts${sep}design-tokens.ts`,
        ),
      ).toBe(true);
      expect(
        matchesAny(
          windowsExcludes,
          `${normalizedRoot}${sep}src${sep}app${sep}__tests__${sep}helper.ts`,
        ),
      ).toBe(true);
    }

    // Windows drive letters may differ in casing between Node and Vite normalized IDs.
    expect(
      matchesAny(
        windowsExcludes,
        'c:/work (1)/src/test/rally.draw+v2/src/domain/scheduler.ts',
      ),
    ).toBe(true);
    expect(
      matchesAny(
        windowsExcludes,
        'c:/work (1)/src/test/rally.draw+v2/src/shared/ui/BottomSheet.tsx',
      ),
    ).toBe(false);

    // Regex metacharacters in the root must be escaped rather than acting as wildcards.
    expect(
      matchesAny(
        windowsExcludes,
        'C:\\work (1)\\src\\test\\rallyXdraw+v2\\src\\domain\\scheduler.ts',
      ),
    ).toBe(false);
  });

  it('defensively merges upstream filter.id shapes without mutating the base preset', () => {
    const extraExclude = [/extra-exclude/];
    const upstreamInclude = /upstream-include/;
    const upstreamExclude = /upstream-exclude/;

    expect(mergeIdFilterExclude(undefined, extraExclude)).toEqual({
      exclude: extraExclude,
    });
    expect(mergeIdFilterExclude(upstreamInclude, extraExclude)).toEqual({
      include: upstreamInclude,
      exclude: extraExclude,
    });
    expect(mergeIdFilterExclude('src/**/*.tsx', extraExclude)).toEqual({
      include: 'src/**/*.tsx',
      exclude: extraExclude,
    });
    expect(
      mergeIdFilterExclude(['src/**/*.tsx', upstreamInclude], extraExclude),
    ).toEqual({
      include: ['src/**/*.tsx', upstreamInclude],
      exclude: extraExclude,
    });
    expect(
      mergeIdFilterExclude(
        { include: upstreamInclude, exclude: upstreamExclude },
        extraExclude,
      ),
    ).toEqual({
      include: upstreamInclude,
      exclude: [upstreamExclude, ...extraExclude],
    });
    expect(
      mergeIdFilterExclude(
        { include: upstreamInclude, exclude: [upstreamExclude] },
        extraExclude,
      ),
    ).toEqual({
      include: upstreamInclude,
      exclude: [upstreamExclude, ...extraExclude],
    });
    expect(
      mergeIdFilterExclude({ include: upstreamInclude }, extraExclude),
    ).toEqual({
      include: upstreamInclude,
      exclude: extraExclude,
    });

    const applyToEnvironmentHook = () => true;
    const baseCodeFilter = /use[A-Z]/;
    const basePreset: RolldownBabelPreset = {
      preset: 'mock-preset',
      rolldown: {
        filter: {
          id: {
            include: upstreamInclude,
            exclude: upstreamExclude,
          },
          code: baseCodeFilter,
        },
        applyToEnvironmentHook,
        optimizeDeps: {
          include: ['react/compiler-runtime'],
        },
      },
    };

    const wrapped = createVitestReactCompilerPreset(basePreset, '/repo');

    expect(basePreset.rolldown.filter?.id).toEqual({
      include: upstreamInclude,
      exclude: upstreamExclude,
    });
    expect(wrapped.rolldown.filter?.code).toBe(baseCodeFilter);
    expect(wrapped.rolldown.applyToEnvironmentHook).toBe(
      applyToEnvironmentHook,
    );
    expect(wrapped.rolldown.optimizeDeps).toEqual({
      include: ['react/compiler-runtime'],
    });
    expect(wrapped.rolldown.filter?.id).toEqual({
      include: upstreamInclude,
      exclude: [upstreamExclude, ...createVitestCompilerExclude('/repo')],
    });

    const filterlessBasePreset: RolldownBabelPreset = {
      preset: 'mock-preset',
      rolldown: {},
    };
    const wrappedFilterless = createVitestReactCompilerPreset(
      filterlessBasePreset,
      '/repo',
    );

    expect(filterlessBasePreset.rolldown.filter).toBeUndefined();
    expect(wrappedFilterless.rolldown.filter?.id).toEqual({
      exclude: createVitestCompilerExclude('/repo'),
    });
  });
});

describe('vitest.config.ts coverage', () => {
  it('configures V8 coverage reporting for src/ with text and lcov outputs', () => {
    const coverage = vitestConfig.test?.coverage;

    expect(coverage).toBeDefined();
    expect(coverage?.provider).toBe('v8');
    expect(coverage?.reporter).toEqual(['text', 'lcov']);
    expect(coverage?.reportsDirectory).toBe('./coverage');
    expect(coverage?.include).toEqual(['src/**/*.{ts,tsx}']);
    expect(coverage?.exclude).toEqual([
      'src/**/__tests__/**',
      'src/**/*.{test,spec}.{ts,tsx}',
      'src/test/**',
      'src/main.tsx',
      'src/**/*.d.ts',
    ]);
  });
});
