# Rally Draw

[![CI](https://github.com/ikuy1203/rally-draw/actions/workflows/ci.yml/badge.svg?branch=main)](https://github.com/ikuy1203/rally-draw/actions/workflows/ci.yml)

**Live App:** [https://rallydraw.ikuy1203.com](https://rallydraw.ikuy1203.com)

**Rally Draw** is an offline-first Progressive Web App (PWA) for badminton and racket-sports club sessions. It dynamically generates fair doubles and singles rotations across **1–6 courts** (`第1コート`–`第6コート`) and up to **24 players** (**4–24 for doubles / 2–24 for singles**), minimizing match-count variance, consecutive sit-outs, and repeated partner/opponent pairings.

Built around the unified **Clean Court Light** design system (`#f6f8f6` soft sage-stone canvas, `#ffffff` elevated cards, and `#0f5132` BWF Forest Green accents) and a concise **Japanese UI**, the app focuses on a direct two-screen flow (**`/` 条件設定 (Setup)** -> **`/match` 対戦表 (Match Board)**) with secondary tools tucked cleanly into on-demand bottom sheets.

---

## Key Features

- **Direct Two-Screen Flow (No Bottom Tab Clutter)**
  - **Screen 1 (`/` — 条件設定):** Select Doubles / Singles, player count (`− / +` steppers + quick chips), court count (`1面`–`6面`), and target rounds, then jump straight into the Match Board (`対戦表を作成`). Optional pre-session member edits, skill-tier balancing, and match timer live inside a collapsed `詳細オプション` section.
  - **Screen 2 (`/match` — 対戦表):** Displays a slim header, single-row round navigator, clean white court cards (`第1コート`–`第6コート`) with dashed net dividers and inline score pills, and a compact `待機中` queue.
- **Dynamic Fair Pairing (1–6 Courts / 4–24 Doubles, 2–24 Singles)**
  - Dynamically generates per-round matchups minimizing match-count variance, consecutive sit-outs, and partner/opponent repeats.
- **On-Demand Bottom Sheets (`メンバー調整` / `公平性チェック` / `戦績・履歴`)**
  - **Roster Sheet (`メンバー調整`):** Add late joiners, edit nicknames (defaulting to `メンバー 1`..), and toggle `参加中` / `休憩中` with fair `gamesOffset` catch-up while preserving locked rounds. Skill tiers (`A` / `B` / `C`) appear only when tier balancing (`レベルバランス考慮`) is enabled.
  - **Analytics Sheet (`公平性チェック` & `戦績・履歴`):** Accessible via the `⋯` overflow menu to audit match-count spread, consecutive sit-outs, pair coverage, win-loss standings, and completed match scores.
- **Optional Slim Countdown Timer**
  - Hidden by default to keep the Match Board calm; when enabled via `詳細オプション` or the `⋯` menu, renders a compact single-line `tabular-nums` countdown bar with Screen Wake Lock support.
- **Local Persistence & QR / URL Snapshot Sharing**
  - Automatically persists session state to `localStorage` (`rally-draw-session`). Supports client-side session snapshot sharing via QR code or `/match#share=` URL fragment (kept out of HTTP requests and server logs), complete with an overwrite confirmation dialog when an active session exists and one-click Undo after import. Session `timerSeconds` is shared while device-local UI visibility (`timerEnabled`) is intentionally excluded so viewers keep their own timer display preference.
- **Offline-First PWA**
  - Uses `vite-plugin-pwa` and a Workbox Service Worker to cache the app shell and assets for reliable offline operation in gymnasiums.

---

## Tech Stack

- **Frontend:** React 19 (with React Compiler), TypeScript (`~6.0`), React Router v8
- **Styling & UI:** Tailwind CSS v4, Radix UI Primitives (`@radix-ui/react-dialog`, `@radix-ui/react-switch`), Lucide React, Google Stitch Design System (`@google/design.md`)
- **State & Sharing:** Zustand (`persist` middleware), `qrcode.react`
- **PWA:** `vite-plugin-pwa` / Workbox
- **Testing & Quality:** Vitest, Testing Library, Playwright (mobile Chromium / WebKit), ESLint, Prettier, Lefthook

---

## Architecture

The codebase uses a feature-based layout centered on separation of concerns and domain invariants.

```text
src/
├── app/         # App shell and 2-screen routing (/ -> SetupPage, /match -> MatchPage)
├── domain/      # UI-agnostic pure TypeScript domain layer (types, invariants, PRNG, dynamic scheduler, fairness metrics)
├── state/       # Persisted Zustand store (sessionStore.ts), Japanese UI copy & label helpers (labels.ts), #share= snapshot codec (urlCodec.ts)
├── features/    # Feature UI modules (setup / match / roster RosterSheet / analytics AnalyticsSheet)
├── shared/      # Shared UI primitives (BottomSheet, ScoreEntryModal, ShareSessionDialog, ErrorBoundary) and utilities (cn, timerAudio, basePath, shareUrl)
├── styles/      # Tailwind v4 design tokens exported from Google Stitch (stitch-tokens.css)
└── test/        # Vitest setup and test helpers
```

---

## Google Stitch Design Workflow

`.stitch/DESIGN.md` (**Rally Draw Clean Court**) serves as the Single Source of Truth for UI tokens and screen design.

- **Design Specification:** [`.stitch/DESIGN.md`](.stitch/DESIGN.md) (defines WCAG AA Clean Court Light colors, typography, radii, motion, and Japanese copy rules)
- **Token Validation & Tailwind v4 Export:**
  - `pnpm design:lint` — validates `.stitch/DESIGN.md` against the `@google/design.md` schema (0 errors, 0 warnings)
  - `pnpm design:check` — verifies `src/styles/stitch-tokens.css` matches `.stitch/DESIGN.md` without modifying files (also enforced in CI)
  - `pnpm design:export` — exports Tailwind v4 `@theme` tokens from `.stitch/DESIGN.md` to `src/styles/stitch-tokens.css`

---

## Development & Verification

Prerequisites: **Node.js 26+** / **pnpm 12**

`pnpm install` runs the `prepare` lifecycle script (`node scripts/prepare-lefthook.ts`) to install and sync the Lefthook `pre-commit` hook (ESLint auto-fix + Prettier) defined in `lefthook.yaml`. Hook installation is skipped automatically in CI (`CI=true`), when `LEFTHOOK=0` is set, or outside a Git repository/worktree. Run `pnpm prepare` to re-sync hooks manually, or `LEFTHOOK=0 git commit ...` to bypass hooks for a single commit.

```bash
pnpm install
pnpm dev

# Expose LAN host for testing on mobile devices
pnpm dev:host

pnpm typecheck
pnpm lint
pnpm format:check

# Run ESLint auto-fix and Prettier formatting together
pnpm fix

pnpm design:lint
pnpm design:check
pnpm design:export

pnpm test:run
pnpm test:coverage

# Emits production bundle and PWA assets (dist/sw.js, dist/manifest.webmanifest)
pnpm build

# Runs mobile Chromium/WebKit suites; locally runs `pnpm build && pnpm preview` (in CI, reuses pre-built dist/ via `pnpm preview`)
pnpm test:e2e
```

### GitHub Actions Lockfile

Workflow dependencies are pinned in `.github/workflows/actions.lock` via [`gh-actions-lock`](https://github.com/github/gh-actions-lock) and verified in CI (`Verify Lockfile`). Dependabot automatically updates `.github/workflows/actions.lock` for onboarded workflows, but adding/removing workflows or editing `uses:` entries requires regenerating the lockfile locally with an authenticated GitHub CLI (`gh`):

```bash
# One-time setup
gh extension install github/gh-actions-lock

# Regenerate .github/workflows/actions.lock (and narrow tags) after workflow edits
gh actions-lock

# Verify the lockfile against workflows and upstream without modifying files
gh actions-lock --verify
```

---

## Contributing, Security & Releases

- See [CONTRIBUTING.md](CONTRIBUTING.md) for development conventions, React Compiler constraints, Stitch token workflow, and release instructions.
- See [SECURITY.md](SECURITY.md) for vulnerability reporting and security architecture details.
- See [CHANGELOG.md](CHANGELOG.md) for release history.

---

## License

This project is licensed under the [MIT License](LICENSE).
