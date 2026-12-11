---
version: alpha
name: Rally Draw Precision Court
description: Mobile-first Japanese badminton and racket-sports match rotation, live court board, roster management, and fairness analytics design system.
---

# Rally Draw Precision Court

## Overview

Rally Draw Precision Court is engineered for high-tempo badminton and racket-sports club sessions in brightly lit community halls and dim evening gymnasiums. The interface pairs crisp editorial clarity with unmistakable athletic utility: deep court-navy anchors (`#00113a`) provide instantaneous legibility, BWF matte emerald courts (`#0d5c4b`) give players immediate spatial orientation, and electric shuttle-volt lime (`#c3f400`) isolates the highest-priority live actions on dark anchors.

Every screen optimizes for one-handed thumb reach on smartphones (`375px–430px`) while scaling cleanly to courtside tablets (`768px–1024px`). Numbers—match counts, scores, court indices, and countdown clocks—always render in tabular monospace alignment so players and organizers can scan rotations from arm's length without layout jitter.

## Colors

The palette enforces strict luminance discipline across both Daylight Hall mode and Gymnasium Dark mode. Shuttle Volt Lime (`#c3f400`) is strictly restricted to dark navy or dark charcoal surfaces (`14.25:1` contrast) and is never placed as text on white or off-white daylight surfaces. Gymnasium Dark mode relies on deep midnight navy surfaces rather than purple or violet tints.

- **Surface (`#f6f8fc`):** Crisp cool gymnasium daylight background canvas.
- **Surface Card (`#ffffff`):** Elevated white card container for setup panels, roster rows, and scoreboard blocks.
- **Surface Subtle (`#eaeff8`):** Recessed container tint for segmented tracks, secondary strips, and inactive tabs.
- **Ink Primary (`#00113a`):** Midnight Court Navy primary typography and active icon ink (`17.31:1` on `surface`).
- **Ink Secondary (`#475569`):** Slate ink for metadata, court capacity hints, and inactive navigation labels (`7.58:1` on `surface-card`).
- **Border Subtle (`#cbd5e1`):** Hairline structural border and unselected court slot surface.
- **Primary (`#00113a`):** Midnight Court Navy brand anchor for primary CTAs, active round tabs, and court header badges.
- **Secondary (`#c3f400`):** Shuttle Volt Lime highlight for active court badges and high-visibility CTAs on dark backgrounds only.
- **Court Surface (`#0d5c4b`):** Matte BWF Emerald court diagram canvas paired strictly with crisp white court lines and ink (`7.93:1`).
- **Court Line (`#ffffff`):** Pure white badminton singles/doubles boundary lines, net marker, and court-top typography.
- **Resting BG (`#fef3c7`) & Resting Ink (`#78350f`):** Warm amber resting queue surface and dark bronze ink (`8.15:1`) identifying sit-out and break-status players.
- **Danger (`#b91c1c`) & Success (`#047857`):** High-contrast status semantics paired with pure white ink (`6.47:1` and `5.48:1`) for validation errors, early-leave actions, and completed match confirmations.
- **Gymnasium Dark Mode (`#081020`, `#101b33`, `#182647`, `#23345b`, `#f1f5f9`, `#94a3b8`):** Low-glare midnight navy layers and `#23345b` hairline borders with crisp slate-white typography (`15.63:1`–`17.34:1`) for dim courtside visibility.

```yaml
colors:
  surface: '#f6f8fc'
  surface-card: '#ffffff'
  surface-subtle: '#eaeff8'
  ink-primary: '#00113a'
  ink-secondary: '#475569'
  border-subtle: '#cbd5e1'
  primary: '#00113a'
  secondary: '#c3f400'
  court-surface: '#0d5c4b'
  court-line: '#ffffff'
  resting-bg: '#fef3c7'
  resting-ink: '#78350f'
  danger: '#b91c1c'
  success: '#047857'
  dark-bg: '#081020'
  dark-card: '#101b33'
  dark-surface-elevated: '#182647'
  dark-ink: '#f1f5f9'
  dark-ink-muted: '#94a3b8'
  dark-border: '#23345b'
```

## Typography

Typography pairs **Plus Jakarta Sans** and **Noto Sans JP** (`'Plus Jakarta Sans', 'Noto Sans JP', sans-serif` composite stack) for clear bilingual Japanese/English headings and body copy, backed by **JetBrains Mono** (`'JetBrains Mono', monospace`) with mandatory `tnum` (`tabular-nums`) for scores, match counters, court codes (`C1`–`C6`), and countdown timers.

```yaml
typography:
  display:
    fontFamily: Plus Jakarta Sans
    fontSize: 28px
    fontWeight: 700
    lineHeight: 1.2
    letterSpacing: -0.02em
  headline-lg:
    fontFamily: Plus Jakarta Sans
    fontSize: 22px
    fontWeight: 700
    lineHeight: 1.25
    letterSpacing: -0.015em
  headline-md:
    fontFamily: Plus Jakarta Sans
    fontSize: 18px
    fontWeight: 700
    lineHeight: 1.3
    letterSpacing: -0.01em
  body-lg:
    fontFamily: Noto Sans JP
    fontSize: 16px
    fontWeight: 500
    lineHeight: 1.5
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
    fontFamily: Plus Jakarta Sans
    fontSize: 15px
    fontWeight: 700
    lineHeight: 1.2
  label-md:
    fontFamily: Plus Jakarta Sans
    fontSize: 13px
    fontWeight: 600
    lineHeight: 1.2
  label-sm:
    fontFamily: Plus Jakarta Sans
    fontSize: 11px
    fontWeight: 600
    lineHeight: 1.2
    letterSpacing: 0.02em
  mono-score:
    fontFamily: JetBrains Mono
    fontSize: 24px
    fontWeight: 700
    lineHeight: 1.1
    letterSpacing: 0em
    fontFeature: tnum
  mono-timer:
    fontFamily: JetBrains Mono
    fontSize: 20px
    fontWeight: 700
    lineHeight: 1.1
    letterSpacing: 0.02em
    fontFeature: tnum
  mono-badge:
    fontFamily: JetBrains Mono
    fontSize: 12px
    fontWeight: 700
    lineHeight: 1.0
    letterSpacing: 0.04em
    fontFeature: tnum
```

## Layout

Layouts target a single-column mobile viewport (`max-width: 480px` centered on phones, expanding to a 2-column court grid at `>= 768px` and `max-width: 960px` on tablets) using `100dvh` height and safe-area insets (`env(safe-area-inset-top)` and `env(safe-area-inset-bottom)`). Sticky primary CTAs dock above the 4-tab bottom navigation bar (`対戦表`, `名簿`, `成績・履歴`, `設定`) with matching scroll padding so interactive controls never overlap court tiles on short viewports (`375x667`). Every interactive tap target maintains a minimum `44px x 44px` hit box.

```yaml
spacing:
  space-xs: 4px
  space-sm: 8px
  space-md: 16px
  space-lg: 24px
  space-xl: 32px
```

## Elevation & Depth

Hierarchy is established primarily through crisp surface contrast and `1px` borders (`#cbd5e1` in light mode, subtle `#23345b` hairlines in dark mode) rather than heavy drop shadows. Only docked sticky action bars and modal dialogs apply restrained ambient elevation so flat court surfaces remain uncluttered and legible under gymnasium overhead lighting.

## Shapes

Geometry balances tactical firmness with approachable athletic curves: `6px` for compact player pills and court badges, `12px` for primary action buttons and court match cards, `16px` for inline cards and panels, `20px` for modal dialogs and elevated sections, `24px` for top-level setup and board containers, and `9999px` pill geometry for round tabs, resting chips, and skill tier tags.

```yaml
rounded:
  sm: 6px
  md: 12px
  lg: 16px
  xl: 20px
  2xl: 24px
  full: 9999px
```

## Motion & Micro-interaction

Transitions stay crisp and restrained: `150ms` for tap feedback, court slot toggles, and active tab indicators; `220ms` for round card transitions and modal drawers. Only `transform` and `opacity` are animated, and all motion honors `prefers-reduced-motion: reduce`.

| Token    | Duration | Delay | Timing Function              | Usage                                              |
| -------- | -------- | ----- | ---------------------------- | -------------------------------------------------- |
| `fast`   | `150ms`  | `0ms` | `cubic-bezier(0.2, 0, 0, 1)` | Button press, court tile toggle, active tab switch |
| `normal` | `220ms`  | `0ms` | `cubic-bezier(0.2, 0, 0, 1)` | Round transition, score dialog open/close, drawer  |

## Voice & Content Strategy

- **Tone of voice:** Direct, athletic, and unambiguous. Default language is natural Japanese (`参加人数`, `使用コート`, `試合開始`, `待機・休憩中`, `成績・履歴`), paired with complete English parity when toggled (`JP` / `EN`).
- **Terminology:** Consistently use `対戦表` (Matches), `名簿` (Players), `成績・履歴` (History), `設定` (Setup), `参加中` (Active), `休憩中` (On Break), and `待機中` (Waiting). Never mix Japanese headers with untagged English placeholders.
- **Numbers & units:** Use `名` (`8名`), `面` (`2面`), `試合` (`3試合`), and `mm:ss` (`10:00`) in Japanese mode, with proper singular/plural forms (`1 match` / `2 matches`) in English mode. All counters use tabular numerals.
- **Empty & edge states:** Provide direct corrective actions—for example, guiding back to `設定` when zero courts are active, or highlighting final-round completion rather than silently wrapping.

## Components

Every component token below binds exclusively to verified WCAG AA (`>= 4.5:1`) color pairings across light and gymnasium dark modes.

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
    rounded: '{rounded.md}'
    padding: 14px
    height: 48px
  secondary-button:
    backgroundColor: '{colors.secondary}'
    textColor: '{colors.primary}'
    typography: '{typography.label-lg}'
    rounded: '{rounded.md}'
    padding: 14px
    height: 48px
  court-card:
    backgroundColor: '{colors.court-surface}'
    textColor: '{colors.court-line}'
    typography: '{typography.body-md}'
    rounded: '{rounded.md}'
    padding: 16px
  court-badge:
    backgroundColor: '{colors.primary}'
    textColor: '{colors.secondary}'
    typography: '{typography.mono-badge}'
    rounded: '{rounded.sm}'
    padding: 6px
  court-slot-idle:
    backgroundColor: '{colors.border-subtle}'
    textColor: '{colors.ink-primary}'
    typography: '{typography.label-md}'
    rounded: '{rounded.sm}'
    padding: 10px
  resting-pill:
    backgroundColor: '{colors.resting-bg}'
    textColor: '{colors.resting-ink}'
    typography: '{typography.label-md}'
    rounded: '{rounded.full}'
    padding: 8px
  subtle-chip:
    backgroundColor: '{colors.surface-subtle}'
    textColor: '{colors.ink-secondary}'
    typography: '{typography.label-sm}'
    rounded: '{rounded.full}'
    padding: 8px
  nav-bar:
    backgroundColor: '{colors.surface-card}'
    textColor: '{colors.ink-primary}'
    typography: '{typography.label-sm}'
    height: 64px
    padding: 8px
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
  dark-panel:
    backgroundColor: '{colors.dark-bg}'
    textColor: '{colors.dark-ink}'
    typography: '{typography.body-md}'
    padding: 16px
  dark-court-card:
    backgroundColor: '{colors.dark-card}'
    textColor: '{colors.dark-ink}'
    typography: '{typography.body-md}'
    rounded: '{rounded.md}'
    padding: 16px
  dark-nav-item:
    backgroundColor: '{colors.dark-surface-elevated}'
    textColor: '{colors.dark-ink-muted}'
    typography: '{typography.label-sm}'
    rounded: '{rounded.sm}'
    padding: 8px
  dark-cta:
    backgroundColor: '{colors.secondary}'
    textColor: '{colors.dark-bg}'
    typography: '{typography.label-lg}'
    rounded: '{rounded.md}'
    padding: 14px
    height: 48px
  dark-slot-idle:
    backgroundColor: '{colors.dark-border}'
    textColor: '{colors.dark-ink}'
    typography: '{typography.label-md}'
    rounded: '{rounded.sm}'
    padding: 10px
```

## Do's and Don'ts

- **Do** pair Shuttle Volt Lime (`#c3f400`) strictly with Midnight Court Navy (`#00113a`) or dark surfaces (`#081020`, `#101b33`, `#182647`).
- **Don't** place `#c3f400` text or icons on `#ffffff`, `#f6f8fc`, or `#eaeff8` light backgrounds (`1.23:1–1.29:1` contrast failure).
- **Do** preserve `tabular-nums` (`font-variant-numeric: tabular-nums`) on all scores, timers, court numbers, and match counts.
- **Don't** introduce purple or violet dark-mode surfaces; keep Gymnasium Dark Mode rooted in midnight navy (`#081020`, `#101b33`, `#182647`).
- **Do** reserve at least `44px x 44px` tap targets for court toggles, steppers, round chips, and bottom navigation items, and pad scrollable content above docked CTAs.
- **Don't** render court diagrams with synthetic sequential labels (`Court 1`); always display the selected court ID (`C1`–`C6`).
