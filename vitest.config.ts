import path from 'node:path';
import babel from '@rolldown/plugin-babel';
import react, { reactCompilerPreset } from '@vitejs/plugin-react';
import { configDefaults, defineConfig } from 'vitest/config';

const VITEST_COMPILER_EXCLUDE = [
  // Pure TypeScript modules (no React components or hooks); skipping Babel keeps
  // domain/state unit suites fast. Update if React hooks are added under these paths.
  /[/\\]src[/\\](?:domain|state|shared[/\\]lib|test)[/\\]/,
  // Compile production components under test rather than test spec harnesses.
  /[/\\]__tests__[/\\]|\.(?:test|spec)\.[cm]?[jt]sx?(?:$|\?)/,
];

function createVitestReactCompilerPreset() {
  const preset = reactCompilerPreset();

  return {
    ...preset,
    rolldown: {
      ...preset.rolldown,
      filter: {
        ...preset.rolldown.filter,
        id: {
          exclude: VITEST_COMPILER_EXCLUDE,
        },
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
  },
  resolve: {
    alias: {
      '@': path.resolve(import.meta.dirname, './src'),
    },
  },
});
