---
version: alpha
name: Rally Draw Clean Court
description: Calm, clutter-free Japanese mobile match rotation design system centered on fast setup and clean court cards.
---

# Rally Draw Clean Court

## Overview

Rally Draw Clean Court strips away dashboard clutter, multi-tab scattering, and jarring neon contrasts in favor of a calm, direct two-step flow: **1. 条件設定 (Setup)** to **2. 対戦表 (Match Board)**. Designed for Japanese badminton and racket-sports club organizers operating smartphones one-handed courtside, the interface uses generous whitespace, crisp white match cards over a soft sage-stone canvas (`#f6f8f6`), and deep BWF Forest Green (`#0f5132`) accents to guide the eye directly to court pairings and waiting players.

Secondary tools—mid-session player adjustments, optional scorekeeping standings, fairness audits, countdown timer, and QR sharing—stay out of the way until summoned via clean bottom sheets or a single overflow menu (`⋯`). All numerical indicators—player counts, court numbers, match counters, scores, and optional timers—use tabular monospace alignment (`tabular-nums`) for effortless scanning.

## Colors

The unified light palette eliminates dual-theme maintenance and harsh neon colors, ensuring calm legibility under both bright daytime windows and overhead gymnasium LEDs. Every foreground/background pair meets WCAG AA (`>= 4.5:1`) contrast.

- **Surface (`#f6f8f6`):** Soft sage-stone app canvas that reduces glare while keeping court cards crisp.
- **Surface Card (`#ffffff`):** Pure white elevated surface for setup groups, court match cards, and bottom sheets.
- **Surface Subtle (`#edf1ee`):** Recessed neutral-sage container for segmented controls, stepper buttons, and subtle badges.
- **Ink Primary (`#141c18`):** Deep charcoal-forest primary ink (`17.1:1` on `surface-card`, `15.9:1` on `surface`).
- **Ink Secondary (`#4b5b53`):** Muted slate-sage ink for labels, cumulative game counts, and helper hints (`7.0:1` on `surface-card`, `6.1:1` on `surface-subtle`).
- **Border Subtle (`#d5ded9`):** Clean `1px` structural border and dashed center-net divider line.
- **Primary (`#0f5132`):** Deep Court Forest Green brand anchor for primary CTAs, active segments, and court header badges (`9.25:1` with `#ffffff`).
- **Primary Subtle (`#e3efe8`):** Soft mint-sage highlight surface for selected player pills and active states (`7.7:1` with `#0f5132`, `13.8:1` with `#141c18`).
- **Resting BG (`#fef3c7`) & Resting Ink (`#78350f`):** Warm amber badge tint (`8.15:1`) reserved strictly for on-break status and consecutive-rest alerts.
- **Resting Accent (`#b45309`):** Warm rich amber accent for rest-count bars and legends (`4.40:1` on `surface-subtle` meeting WCAG AA non-text `>= 3:1`, `5.02:1` on `surface-card`), clearly distinct from `primary`.
- **Danger (`#b91c1c`) & Success (`#15803d`):** High-contrast semantic accents paired with pure white ink (`6.47:1` and `5.02:1`).

```yaml
colors:
  surface: '#f6f8f6'
  surface-card: '#ffffff'
  surface-subtle: '#edf1ee'
  ink-primary: '#141c18'
  ink-secondary: '#4b5b53'
  border-subtle: '#d5ded9'
  primary: '#0f5132'
  primary-subtle: '#e3efe8'
  resting-bg: '#fef3c7'
  resting-ink: '#78350f'
  resting-accent: '#b45309'
  danger: '#b91c1c'
  success: '#15803d'
```

## Typography

Typography pairs **Plus Jakarta Sans** and **Noto Sans JP** (`'Plus Jakarta Sans', 'Noto Sans JP', sans-serif`) for clean Japanese UI hierarchy, with **JetBrains Mono** (`'JetBrains Mono', monospace`, `tabular-nums`) for all numbers, court badges, round counters, scores, and timers.

```yaml
typography:
  display:
    fontFamily: Plus Jakarta Sans
    fontSize: 26px
    fontWeight: 700
    lineHeight: 1.2
    letterSpacing: -0.02em
  headline-lg:
    fontFamily: Noto Sans JP
    fontSize: 20px
    fontWeight: 700
    lineHeight: 1.3
    letterSpacing: -0.01em
  headline-md:
    fontFamily: Noto Sans JP
    fontSize: 16px
    fontWeight: 700
    lineHeight: 1.35
  body-lg:
    fontFamily: Noto Sans JP
    fontSize: 16px
    fontWeight: 600
    lineHeight: 1.45
  body-md:
    fontFamily: Noto Sans JP
    fontSize: 14px
    fontWeight: 400
    lineHeight: 1.5
  body-sm:
    fontFamily: Noto Sans JP
    fontSize: 12px
    fontWeight: 400
    lineHeight: 1.45
  label-lg:
    fontFamily: Noto Sans JP
    fontSize: 15px
    fontWeight: 700
    lineHeight: 1.2
  label-md:
    fontFamily: Noto Sans JP
    fontSize: 13px
    fontWeight: 600
    lineHeight: 1.2
  label-sm:
    fontFamily: Noto Sans JP
    fontSize: 11px
    fontWeight: 600
    lineHeight: 1.2
    letterSpacing: 0.01em
  mono-score:
    fontFamily: JetBrains Mono
    fontSize: 22px
    fontWeight: 700
    lineHeight: 1.1
    letterSpacing: 0em
    fontFeature: tnum
  mono-timer:
    fontFamily: JetBrains Mono
    fontSize: 18px
    fontWeight: 700
    lineHeight: 1.1
    letterSpacing: 0.02em
    fontFeature: tnum
  mono-badge:
    fontFamily: JetBrains Mono
    fontSize: 12px
    fontWeight: 700
    lineHeight: 1.0
    letterSpacing: 0.02em
    fontFeature: tnum
```

## Layout

The application uses NO bottom tab navigation bar, dedicating full vertical viewport space (`100dvh` with `env(safe-area-inset-top)` and `env(safe-area-inset-bottom)`) to the active task. Mobile screens center within `max-width: 520px` (expanding to a 2-column court grid at `>= 768px` up to `920px` on tablets). Every interactive control maintains at least a `44px x 44px` tap target.

- **Screen 1 — 条件設定 (Setup):** Single vertical flow (`ダブルス/シングルス` -> `参加人数` -> `コート数 1〜6面` -> `試合数` -> collapsed `詳細オプション`) anchored by a single bottom primary CTA (`対戦表を作成`).
- **Screen 2 — 対戦表 (Match Board):** Slim top bar (`← 条件設定`, session summary pill, `メンバー` button, `⋯` menu), single-row round stepper (`◀ 第1試合 / 10 ▶`), optional slim 1-line timer (hidden unless enabled), clean white Court Cards (`第1コート`, `第2コート`...), and a compact `待機中・N名` bar at the bottom.
- **On-Demand Bottom Sheets:** `メンバー調整`, `戦績・履歴`, `公平性チェック`, and `QR共有` open as modal bottom sheets with `24px` top corners over the Match Board.

```yaml
spacing:
  space-xs: 4px
  space-sm: 8px
  space-md: 16px
  space-lg: 24px
  space-xl: 32px
```

## Elevation & Depth

Cards sit cleanly on `#f6f8f6` using `#ffffff` fill and `1px solid #d5ded9` borders without heavy shadows or nested boxes-inside-boxes. Bottom sheets and floating dialogs apply soft ambient elevation (`0 12px 32px rgba(20, 28, 24, 0.12)`) over a subtle `rgba(20, 28, 24, 0.4)` backdrop.

## Shapes

```yaml
rounded:
  sm: 8px
  md: 12px
  lg: 16px
  xl: 20px
  2xl: 24px
  full: 9999px
```

## Motion & Micro-interaction

| Token    | Duration | Delay | Timing Function              | Usage                                         |
| -------- | -------- | ----- | ---------------------------- | --------------------------------------------- |
| `fast`   | `150ms`  | `0ms` | `cubic-bezier(0.2, 0, 0, 1)` | Button press, count pill select, round switch |
| `normal` | `220ms`  | `0ms` | `cubic-bezier(0.2, 0, 0, 1)` | Bottom sheet slide-up, score modal open/close |

## Voice & Content Strategy

- **Japanese-Only Clarity:** All UI copy is concise, natural Japanese (`ダブルス`, `シングルス`, `参加人数`, `コート数`, `試合数`, `対戦表を作成`, `第1コート`, `待機`, `メンバー`, `スコア入力`). No theme switcher or language switcher appears anywhere.
- **Noise Reduction:** Never render redundant `TEAM A` / `TEAM B` headers, permanent `ダブルス` badges on every court card, or `(B)` skill tier badges when tier balancing is turned off.

## Components

```yaml
components:
  app-shell:
    backgroundColor: '{colors.surface}'
    textColor: '{colors.ink-primary}'
    typography: '{typography.body-md}'
    padding: 16px
  primary-button:
    backgroundColor: '{colors.primary}'
    textColor: '{colors.surface-card}'
    typography: '{typography.label-lg}'
    rounded: '{rounded.lg}'
    padding: 14px
    height: 52px
  subtle-button:
    backgroundColor: '{colors.surface-subtle}'
    textColor: '{colors.ink-primary}'
    typography: '{typography.label-md}'
    rounded: '{rounded.md}'
    padding: 10px
    height: 44px
  court-card:
    backgroundColor: '{colors.surface-card}'
    textColor: '{colors.ink-primary}'
    typography: '{typography.body-lg}'
    rounded: '{rounded.xl}'
    padding: 16px
  court-badge:
    backgroundColor: '{colors.primary}'
    textColor: '{colors.surface-card}'
    typography: '{typography.label-sm}'
    rounded: '{rounded.sm}'
    padding: 6px
  selected-pill:
    backgroundColor: '{colors.primary-subtle}'
    textColor: '{colors.primary}'
    typography: '{typography.label-md}'
    rounded: '{rounded.full}'
    padding: 8px
  waiting-chip:
    backgroundColor: '{colors.surface-subtle}'
    textColor: '{colors.ink-secondary}'
    typography: '{typography.label-md}'
    rounded: '{rounded.full}'
    padding: 8px
  idle-pill:
    backgroundColor: '{colors.border-subtle}'
    textColor: '{colors.ink-primary}'
    typography: '{typography.label-sm}'
    rounded: '{rounded.full}'
    padding: 6px
  resting-badge:
    backgroundColor: '{colors.resting-bg}'
    textColor: '{colors.resting-ink}'
    typography: '{typography.label-sm}'
    rounded: '{rounded.full}'
    padding: 6px
  resting-bar:
    backgroundColor: '{colors.resting-accent}'
    textColor: '{colors.surface-card}'
    typography: '{typography.label-sm}'
    rounded: '{rounded.full}'
    padding: 4px
  danger-badge:
    backgroundColor: '{colors.danger}'
    textColor: '{colors.surface-card}'
    typography: '{typography.label-sm}'
    rounded: '{rounded.full}'
    padding: 6px
  success-badge:
    backgroundColor: '{colors.success}'
    textColor: '{colors.surface-card}'
    typography: '{typography.label-sm}'
    rounded: '{rounded.full}'
    padding: 6px
```

## Do's and Don'ts

- **Do** keep the two primary screens (`条件設定` and `対戦表`) free of bottom tab bars, language toggles, and theme switches.
- **Don't** stack three redundant controls (stepper + slider + preset grid) for a single number; pair clean `-` / `+` steppers with compact quick-select pills only where helpful.
- **Do** render court cards on crisp `#ffffff` surfaces with a clean center dashed net divider and `VS` marker rather than heavy dark-green nested boxes.
- **Don't** display `A/B/C` skill tier pills unless `レベルバランス考慮` is explicitly enabled, and keep `公平性チェック` and `戦績・履歴` tucked inside the `⋯` menu sheets.
