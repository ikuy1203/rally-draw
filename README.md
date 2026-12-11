# Rally Draw

**Rally Draw** is an offline-first Progressive Web App (PWA) for badminton and racket-sports club sessions. It dynamically generates fair doubles and singles rotations across **1–6 courts** (`C1`–`C6`) and up to **24 players** (**4–24 for doubles / 2–24 for singles**), minimizing match-count variance, consecutive sit-outs, and repeated partner/opponent pairings. It is designed for offline gymnasium use, one-handed smartphone operation, and high-contrast Gymnasium Dark Mode.

---

## Key Features

- **Dynamic Fair Pairing (1–6 Courts / 4–24 Doubles, 2–24 Singles)**
  - Supports both doubles and singles. Dynamically generates per-round matchups based on active court IDs (`C1`–`C6`) and player count, minimizing match-count variance, consecutive sit-outs, and partner/opponent repeats.
- **Live Court Board & Waiting/Break Queue**
  - Renders active matches on court-line cards labeled with actual court numbers (`C1`–`C6`), alongside the current round's waiting and on-break queue with cumulative game-count badges.
- **Mid-Session Roster Management**
  - Supports custom nicknames, skill tiers (`A` / `B` / `C`), and Active / On Break toggles. Applies a fair `gamesOffset` for late joiners and returning players so remaining rounds are safely recalculated while preserving locked rounds.
- **Scorekeeping, Leaderboard & Fairness Audit**
  - Supports match score entry and editing, win-loss and point-differential standings, and a fairness summary tracking match-count spread and maximum consecutive sit-outs across all players.
- **Countdown Round Timer**
  - Provides a start / pause / reset countdown timer aligned with court progression, styled with `tabular-nums` for legibility.
- **Local Persistence & QR / URL Snapshot Sharing**
  - Automatically persists session state to `localStorage` so progress survives reloads. Supports one-time session snapshot sharing via QR code or `?share=` URL, with an overwrite confirmation dialog when an active session exists and one-click Undo after import.
- **Daylight Hall & Gymnasium Dark Mode + Bilingual UI (JP / EN)**
  - Switches between a light theme (**Daylight Hall**) for bright daytime halls and a glare-free, high-contrast dark theme (**Gymnasium Dark**) for dimly lit evening gyms. Defaults to Japanese UI with an instant English toggle.
- **Offline-First PWA**
  - Uses `vite-plugin-pwa` and a Workbox Service Worker to cache the app shell and assets for reliable offline operation in gyms with limited connectivity.

---

## Tech Stack

- **Frontend:** React 19, TypeScript (`~5.9`), React Router v7
- **Styling & UI:** Tailwind CSS v4, Radix UI Primitives, Lucide React, Google Stitch Design System (`@google/design.md`)
- **State & Sharing:** Zustand (`persist` middleware), `qrcode.react`
- **PWA:** `vite-plugin-pwa` / Workbox
- **Testing & Quality:** Vitest, Testing Library, Playwright (mobile Chromium / WebKit), ESLint, Prettier, Lefthook

---

## Architecture

The codebase uses a feature-based layout centered on separation of concerns and domain invariants.

```text
src/
├── app/         # App shell and routing (AppShell, router)
├── domain/      # UI-agnostic pure TypeScript domain layer (types, invariants, PRNG, dynamic scheduler, fairness metrics)
├── state/       # Persisted Zustand store (sessionStore.ts), bilingual dictionary (i18n.ts), ?share= snapshot codec (urlCodec.ts)
├── features/    # Feature UI modules (setup / match / players / history)
├── shared/      # Shared UI and utilities (ui: ErrorBoundary / ShareSessionDialog, lib: cn / timerAudio)
├── styles/      # Tailwind v4 design tokens exported from Google Stitch (stitch-tokens.css)
├── assets/      # Lightweight vector brand icon (icon.svg)
└── test/        # Vitest setup and test helpers
```

---

## Google Stitch Design Workflow

`.stitch/DESIGN.md` serves as the Single Source of Truth for UI tokens and screen design.

- **Design Specification:** [`.stitch/DESIGN.md`](.stitch/DESIGN.md) (defines colors, typography, radii, motion, WCAG AA contrast pairs, and copy rules)
- **Token Validation & Tailwind v4 Export:**
  - `pnpm design:lint` — validates `.stitch/DESIGN.md` against the `@google/design.md` schema (maintaining 0 errors and 0 warnings)
  - `pnpm design:export` — exports Tailwind v4 `@theme` tokens from `.stitch/DESIGN.md` to `src/styles/stitch-tokens.css`
- **Stitch MCP Sync Script (`.stitch/sync-stitch.mjs`):**
  - Run `STITCH_API_KEY=... node .stitch/sync-stitch.mjs` to upload `DESIGN.md`, generate and fetch the primary screens (`setup`, `match`, `players`, `history`), and save artifacts to `.stitch/designs/` and `.stitch/metadata.json`. Never commit or print API keys.

---

## Development & Verification

Prerequisites: **Node.js 22+** / **pnpm 12**

```bash
pnpm install
pnpm dev

# Expose LAN host for testing on mobile devices
pnpm dev:host

pnpm typecheck
pnpm lint
pnpm format:check

# Run Prettier formatting and ESLint auto-fix together
pnpm fix

pnpm design:lint
pnpm design:export
STITCH_API_KEY=... node .stitch/sync-stitch.mjs

pnpm test:run

# Emits production bundle and PWA assets (dist/sw.js, dist/manifest.webmanifest)
pnpm build

# Runs mobile Chromium/WebKit suites; playwright.config.ts automatically runs `pnpm build && pnpm preview`
pnpm test:e2e
```
