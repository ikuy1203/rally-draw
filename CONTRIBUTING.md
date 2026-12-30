# Contributing to Rally Draw

Thank you for considering contributing to **Rally Draw**! This document outlines repository conventions, local setup, quality checks, and release guidelines.

## Prerequisites & Local Setup

- **Node.js**: 26.x (see `.node-version`)
- **Package Manager**: `pnpm` 12 (`packageManager` in `package.json`)

```bash
pnpm install
pnpm dev
```

`pnpm install` runs the `prepare` lifecycle script (`node scripts/prepare-lefthook.ts`) to install the Lefthook `pre-commit` hook (`lefthook.yaml`), which runs ESLint (`--fix --max-warnings=0`) and Prettier on staged files. Set `LEFTHOOK=0` to bypass hooks for a single commit if needed.

## Verification Checklist

Run the same checks enforced by CI (`.github/workflows/ci.yml`) before opening a pull request:

```bash
pnpm design:lint
pnpm design:check
pnpm typecheck
pnpm lint
pnpm format:check
pnpm test:run
pnpm build
pnpm test:e2e
```

Use `pnpm fix` to run ESLint auto-fix and Prettier together. On a fresh local checkout, install Playwright browsers once before running E2E tests (`pnpm exec playwright install chromium webkit`).

## Architecture & Boundary Rules

- **Domain Purity (`src/domain/`)**: Keep `src/domain/` completely free of UI, router, styling, and store dependencies (`react`, `react-router`, `zustand`, `@radix-ui/*`, `lucide-react`, `qrcode.react`, etc.) and upper application layer imports. These boundaries are enforced by ESLint (`Domain Boundary Config` in `eslint.config.js`).
- **E2E Compatibility (`src/state/labels.ts`)**: Keep relative imports inside `src/state/labels.ts` so it remains compilable under `tsconfig.e2e.json` (Playwright tests do not use the `@/*` path alias).
- **Share Snapshot Contract (`src/state/urlCodec/`)**: Share links use URL fragments (`/match#share=<token>`) so player names and match state stay strictly client-side. Device-local UI state such as `timerEnabled` and `highlightedPlayerId` is intentionally excluded from share snapshots (`config.timerSeconds` is included).

## React Compiler Constraints

- `babel-plugin-react-compiler` runs in both Vite production builds (`vite.config.ts`) and Vitest (`vitest.config.ts`).
- `eslint-plugin-react-hooks` v7 is the single authoritative linter for Hooks and React Compiler rules (`eslint.config.js`).
- Avoid patterns that cause React Compiler bailouts inside component bodies (for example, `try...finally` blocks); extract imperative lifecycle helpers to module scope instead (see `createScreenWakeLockManager` in `src/app/AppShell.tsx`).
- Pure non-React directories (`src/domain`, `src/state`, `src/shared/lib`, `src/test`) are excluded from Babel compilation in `vitest.config.ts` (`createVitestCompilerExclude`) for speed. Update that filter if you ever add React Hooks under those paths.

## Google Stitch `DESIGN.md` Token Workflow

`.stitch/DESIGN.md` is the Single Source of Truth for Clean Court Light design tokens and UI guidelines:

1. Edit `.stitch/DESIGN.md`.
2. Regenerate `src/styles/stitch-tokens.css` with `pnpm design:export`.
3. Verify zero errors/warnings and token parity with `pnpm design:lint && pnpm design:check`.

Do not edit `src/styles/stitch-tokens.css` directly without updating `.stitch/DESIGN.md` first.

## GitHub Actions Lockfile

Workflow dependencies in `.github/workflows/*.yml` are pinned via `.github/workflows/actions.lock` using [`gh-actions-lock`](https://github.com/github/gh-actions-lock) and checked by `.github/workflows/verify-lockfile.yml`. Whenever you add, remove, or change a `uses:` reference in a workflow, regenerate and verify the lockfile:

```bash
gh actions-lock
gh actions-lock --verify
```

## Language, Commits & Pull Requests

- **Language**: Write code identifiers, comments, commits, issues, PRs, and repository documentation in **English**. End-user UI copy follows the concise **Japanese** style defined in `.stitch/DESIGN.md` and `src/state/labels.ts`.
- **Commits**: Follow [Conventional Commits](https://www.conventionalcommits.org/) with a concise imperative English subject (e.g., `feat(match): ...`, `fix(roster): ...`, `refactor(state): ...`, `test: ...`, `docs: ...`, `chore: ...`, `ci: ...`).
- **Pull Requests**: Keep PRs focused, link related issues (`Closes #<number>`), and complete the checklist in `.github/pull_request_template.md`.

## Versioning & Release Process

Rally Draw follows [Semantic Versioning 2.0.0](https://semver.org/) and documents user-facing changes in `CHANGELOG.md` ([Keep a Changelog 1.1.0](https://keepachangelog.com/en/1.1.0/)).

To publish a release:

1. Update `"version"` in `package.json` and move entries from `[Unreleased]` to `[X.Y.Z] - YYYY-MM-DD` (with updated comparison links) in `CHANGELOG.md`.
2. Merge the release PR into `main` after all CI checks pass.
3. Tag `main` with an annotated tag and create the GitHub Release using the corresponding `CHANGELOG.md` section (or `--generate-notes` to append auto-generated PR links):

   ```bash
   git checkout main && git pull --ff-only
   git tag -a vX.Y.Z -m "Release vX.Y.Z"
   git push origin vX.Y.Z
   gh release create vX.Y.Z --title "vX.Y.Z" --notes-file <release-notes.md>
   ```
