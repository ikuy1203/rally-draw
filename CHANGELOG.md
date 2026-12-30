# Changelog

All notable changes to this project will be documented in this file.

The format is based on [Keep a Changelog](https://keepachangelog.com/en/1.1.0/),
and this project adheres to [Semantic Versioning](https://semver.org/spec/v2.0.0.html).

## [Unreleased]

## [1.0.0] - 2026-12-30

Initial public release of **Rally Draw** ([https://rallydraw.ikuy1203.com](https://rallydraw.ikuy1203.com)).

### Added

- **Direct Two-Screen Clean Court Light UI**: Setup (`/`) and Match Board (`/match`) flows built on the `.stitch/DESIGN.md` design system with WCAG AA contrast and a concise Japanese UI.
- **Dynamic Fair Pairing Scheduler**: Supports doubles (4–24 players) and singles (2–24 players) across 1–6 courts (`第1コート`–`第6コート`), minimizing match-count spread, consecutive sit-outs, and repeated partner/opponent pairings, with optional skill-tier balancing (`A` / `B` / `C`).
- **On-Demand Roster & Analytics Sheets**: Mid-session player additions, nickname edits, pause/resume toggling with fair `gamesOffset` catch-up, fairness audit metrics, win-loss standings, and completed match score history.
- **Optional Slim Countdown Timer**: Hidden by default on the Match Board with `tabular-nums` display, Web Audio chime, vibration feedback, and Screen Wake Lock support.
- **Offline-First PWA & Local Persistence**: Automatic `localStorage` persistence (`rally-draw-session`) and Workbox Service Worker caching via `vite-plugin-pwa`.
- **Client-Side QR & URL Snapshot Sharing (`/match#share=`)**: Encodes session state into a URL fragment so shared payloads stay client-side and out of HTTP requests/server logs, with overwrite confirmation and one-click Undo. Device-local UI visibility (`timerEnabled`) is intentionally excluded from snapshots while session `timerSeconds` is preserved.
- **Security, Accessibility & Quality Tooling**: HTTP security headers in `vercel.json` (CSP, `Referrer-Policy: no-referrer`, `X-Frame-Options: DENY`, `Permissions-Policy`), Playwright mobile Chromium/WebKit E2E + `axe-core` accessibility audits, Vitest coverage reporting, React Compiler checks, and GitHub Actions lockfile verification.
- **Project Governance & Community Docs**: MIT license, `CONTRIBUTING.md`, `SECURITY.md`, `CHANGELOG.md`, and GitHub PR/Issue templates.

[Unreleased]: https://github.com/ikuy1203/rally-draw/compare/v1.0.0...HEAD
[1.0.0]: https://github.com/ikuy1203/rally-draw/releases/tag/v1.0.0
