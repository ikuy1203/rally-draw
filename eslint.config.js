import eslintReact from '@eslint-react/eslint-plugin';
import pluginJs from '@eslint/js';
import pluginStylistic from '@stylistic/eslint-plugin';
import pluginVitest from '@vitest/eslint-plugin';
import { defineConfig } from 'eslint/config';
import configPrettier from 'eslint-config-prettier';
import { createTypeScriptImportResolver } from 'eslint-import-resolver-typescript';
import { importX } from 'eslint-plugin-import-x';
import pluginJsxA11y from 'eslint-plugin-jsx-a11y';
import pluginHooks from 'eslint-plugin-react-hooks';
import pluginRefresh from 'eslint-plugin-react-refresh';
import pluginSimpleImportSort from 'eslint-plugin-simple-import-sort';
import pluginUnusedImports from 'eslint-plugin-unused-imports';
import globals from 'globals';
import tsEsLint from 'typescript-eslint';

const reactConfig = {
  name: 'React Config',
  files: ['src/**/*.{js,ts,jsx,tsx}'],
  extends: [
    eslintReact.configs['recommended-type-checked'],
    pluginHooks.configs.flat.recommended,
    pluginRefresh.configs.vite,
    pluginJsxA11y.flatConfigs.recommended,
  ],
  rules: {
    // Keep eslint-plugin-react-hooks v7 as the single authoritative source for
    // Hooks and React Compiler checks; disable overlapping @eslint-react rules.
    '@eslint-react/rules-of-hooks': 'off',
    '@eslint-react/exhaustive-deps': 'off',
    '@eslint-react/error-boundaries': 'off',
    '@eslint-react/purity': 'off',
    '@eslint-react/set-state-in-effect': 'off',
    '@eslint-react/set-state-in-render': 'off',
    '@eslint-react/static-components': 'off',
    '@eslint-react/unsupported-syntax': 'off',
    '@eslint-react/use-memo': 'off',
  },
};

const importConfig = {
  name: 'Import Config',
  files: [
    'src/**/*.{js,ts,jsx,tsx}',
    'e2e/**/*.{js,ts,jsx,tsx}',
    'scripts/**/*.{js,mjs,cjs,ts,mts,cts}',
  ],
  plugins: {
    'import-x': importX,
    'simple-import-sort': pluginSimpleImportSort,
    'unused-imports': pluginUnusedImports,
  },
  settings: {
    ...importX.flatConfigs.typescript.settings,
    'import-x/resolver-next': [
      createTypeScriptImportResolver({
        alwaysTryTypes: true,
        project: './tsconfig.json',
      }),
    ],
  },
  rules: {
    ...importX.flatConfigs.typescript.rules,
    'import-x/extensions': [
      'error',
      'ignorePackages',
      {
        js: 'never',
        jsx: 'never',
        ts: 'never',
        tsx: 'never',
      },
    ],
    'simple-import-sort/imports': [
      'error',
      {
        groups: [
          ['^react(-dom)?', '^node:', '^@?\\w', '^@/.*', '^\\.+/(?!assets/)'],
          ['^.+\\.json$', '^.+\\.(svg|png|jpg)$', '^.+\\.s?css$'],
        ],
      },
    ],
    'simple-import-sort/exports': 'error',
    'import-x/first': 'error',
    'import-x/newline-after-import': 'error',
    'import-x/no-duplicates': 'error',

    '@typescript-eslint/no-unused-vars': 'off',
    'unused-imports/no-unused-imports': 'error',
    'unused-imports/no-unused-vars': [
      'error',
      {
        args: 'after-used',
        argsIgnorePattern: '^_',
        caughtErrorsIgnorePattern: '^_',
        destructuredArrayIgnorePattern: '^_',
        vars: 'all',
        varsIgnorePattern: '^_',
      },
    ],
  },
};

const stylisticConfig = {
  name: 'Stylistic Config',
  files: [
    'src/**/*.{js,ts,jsx,tsx}',
    'e2e/**/*.{js,ts,jsx,tsx}',
    'scripts/**/*.{js,mjs,cjs,ts,mts,cts}',
  ],
  plugins: { '@stylistic': pluginStylistic },
  rules: {
    '@stylistic/padding-line-between-statements': [
      'error',
      { blankLine: 'always', prev: '*', next: 'return' },
      { blankLine: 'always', prev: '*', next: ['function', 'class'] },
      { blankLine: 'always', prev: '*', next: ['if', 'switch'] },
      { blankLine: 'always', prev: 'directive', next: '*' },
      { blankLine: 'never', prev: 'directive', next: 'directive' },
    ],
  },
};

const testConfig = {
  ...pluginVitest.configs.recommended,
  name: 'Test Config',
  files: [
    'src/**/*.{test,spec}.{js,ts,jsx,tsx}',
    'src/**/__tests__/**/*.{js,ts,jsx,tsx}',
    'scripts/**/*.{test,spec}.{js,mjs,cjs,ts,mts,cts}',
    'scripts/**/__tests__/**/*.{js,mjs,cjs,ts,mts,cts}',
  ],
};

const e2eConfig = {
  name: 'E2E Config',
  files: ['e2e/**/*.{js,ts,jsx,tsx}'],
  languageOptions: {
    globals: {
      ...globals.node,
    },
  },
};

const scriptsConfig = {
  name: 'Scripts Config',
  files: ['scripts/**/*.{js,mjs,cjs,ts,mts,cts}'],
  languageOptions: {
    globals: {
      ...globals.node,
    },
  },
};

const scriptsRuntimeConfig = {
  name: 'Scripts Runtime Config',
  files: ['scripts/**/*.{js,mjs,cjs,ts,mts,cts}'],
  ignores: [
    'scripts/**/*.{test,spec}.{js,mjs,cjs,ts,mts,cts}',
    'scripts/**/__tests__/**/*.{js,mjs,cjs,ts,mts,cts}',
  ],
  rules: {
    // Node native TypeScript execution requires explicit file extensions on relative imports.
    'import-x/extensions': [
      'error',
      'ignorePackages',
      {
        js: 'always',
        mjs: 'always',
        cjs: 'always',
        ts: 'always',
        mts: 'always',
        cts: 'always',
      },
    ],
  },
};

const domainBoundaryConfig = {
  name: 'Domain Boundary Config',
  files: ['src/domain/**/*.{js,ts,jsx,tsx}'],
  rules: {
    'no-restricted-imports': [
      'error',
      {
        patterns: [
          {
            regex: '^(react|react-dom|react-router|zustand)(/.*)?$',
            message:
              'src/domain must remain UI- and store-agnostic; do not import React, Router, or Zustand.',
          },
          {
            regex: '^@/(?!domain(?:/|$))|^@/domain/(?:.+/)?\\.\\.(?:/|$)',
            message:
              'src/domain cannot import from upper application layers outside @/domain.',
          },
        ],
      },
    ],
    'import-x/no-restricted-paths': [
      'error',
      {
        zones: [
          {
            target: './src/domain',
            from: './src',
            except: ['./domain'],
            message:
              'src/domain cannot import from upper application layers outside src/domain.',
          },
          {
            target: './src/domain',
            from: './e2e',
            message: 'src/domain cannot import from e2e.',
          },
        ],
      },
    ],
  },
};

export default defineConfig([
  { files: ['**/*.{js,mjs,cjs,ts,mts,cts,jsx,tsx}'] },
  {
    ignores: [
      '{dist,build,public,node_modules}/**',
      '.stitch/**',
      'playwright-report/**',
      'test-results/**',
      '**/*.config.*',
    ],
  },
  {
    languageOptions: {
      globals: {
        ...globals.browser,
        ...globals.es2025,
      },
      parserOptions: {
        project: ['tsconfig.json', 'tsconfig.*.json'],
      },
    },
  },
  pluginJs.configs.recommended,
  tsEsLint.configs.recommendedTypeChecked,
  tsEsLint.configs.stylistic,
  reactConfig,
  importConfig,
  testConfig,
  e2eConfig,
  scriptsConfig,
  scriptsRuntimeConfig,
  domainBoundaryConfig,
  stylisticConfig,
  configPrettier,
]);
