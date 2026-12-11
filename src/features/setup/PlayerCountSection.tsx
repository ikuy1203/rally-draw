import * as Slider from '@radix-ui/react-slider';
import { Minus, Plus } from 'lucide-react';
import type { Translations } from '@/state';

const PLAYER_PRESETS = [4, 6, 8, 12, 16] as const;

interface PlayerCountSectionProps {
  readonly playerCount: number;
  readonly activeCount: number;
  readonly minPlayers: number;
  readonly maxPlayers: number;
  readonly t: Translations['setup'];
  readonly activeSummaryText?: string;
  readonly onChangeCount: (count: number) => void;
}

export function PlayerCountSection({
  playerCount,
  activeCount,
  minPlayers,
  maxPlayers,
  t,
  activeSummaryText,
  onChangeCount,
}: PlayerCountSectionProps) {
  const range = Math.max(1, maxPlayers - minPlayers);
  const ticks = Array.from(
    new Set(
      [minPlayers, 8, 16, maxPlayers].filter(
        (tick) => tick >= minPlayers && tick <= maxPlayers,
      ),
    ),
  );

  return (
    <section
      aria-labelledby="setup-players-heading"
      className="border-border-subtle bg-surface-card dark:border-dark-border dark:bg-dark-card flex flex-col gap-4 rounded-2xl border p-4"
    >
      <div className="flex items-center justify-between gap-3">
        <div className="flex flex-col gap-1">
          <h2
            id="setup-players-heading"
            className="text-ink-primary dark:text-dark-ink text-lg font-bold"
          >
            {t.playersTitle}
          </h2>
          <p className="text-ink-secondary dark:text-dark-ink-muted text-xs">
            {t.playersRange}
          </p>
          {activeCount !== playerCount && activeSummaryText ? (
            <span className="bg-resting-bg text-resting-ink mt-0.5 inline-flex w-fit rounded-full px-2.5 py-0.5 text-[11px] font-semibold tabular-nums dark:bg-amber-950/60 dark:text-amber-200">
              {activeSummaryText}
            </span>
          ) : null}
        </div>

        <div className="flex items-center gap-2">
          <button
            type="button"
            aria-label={t.decreasePlayers}
            disabled={playerCount <= minPlayers}
            onClick={() => onChangeCount(Math.max(minPlayers, playerCount - 1))}
            className="border-border-subtle bg-surface-subtle text-ink-primary hover:border-primary/40 dark:border-dark-border dark:bg-dark-surface-elevated dark:text-dark-ink dark:hover:border-dark-ink-muted inline-flex min-h-[44px] min-w-[44px] items-center justify-center rounded-xl border transition-transform active:scale-[0.96] disabled:cursor-not-allowed disabled:opacity-40 motion-reduce:transition-none motion-reduce:active:scale-100"
          >
            <Minus className="h-5 w-5" aria-hidden="true" />
          </button>

          <span className="text-ink-primary dark:text-dark-ink min-w-[76px] text-center font-mono text-2xl font-bold tabular-nums">
            {t.formatPlayerCount(playerCount)}
          </span>

          <button
            type="button"
            aria-label={t.increasePlayers}
            disabled={playerCount >= maxPlayers}
            onClick={() => onChangeCount(Math.min(maxPlayers, playerCount + 1))}
            className="border-border-subtle bg-surface-subtle text-ink-primary hover:border-primary/40 dark:border-dark-border dark:bg-dark-surface-elevated dark:text-dark-ink dark:hover:border-dark-ink-muted inline-flex min-h-[44px] min-w-[44px] items-center justify-center rounded-xl border transition-transform active:scale-[0.96] disabled:cursor-not-allowed disabled:opacity-40 motion-reduce:transition-none motion-reduce:active:scale-100"
          >
            <Plus className="h-5 w-5" aria-hidden="true" />
          </button>
        </div>
      </div>

      <div className="flex flex-col gap-1">
        <Slider.Root
          min={minPlayers}
          max={maxPlayers}
          step={1}
          value={[playerCount]}
          onValueChange={(values) => {
            const next = values[0];

            if (next !== undefined && next !== playerCount) {
              onChangeCount(next);
            }
          }}
          className="relative flex h-11 w-full cursor-pointer touch-none items-center select-none"
        >
          <Slider.Track className="bg-surface-subtle dark:bg-dark-surface-elevated relative h-2.5 w-full grow overflow-hidden rounded-full">
            <Slider.Range className="bg-primary dark:bg-secondary absolute h-full rounded-full" />
          </Slider.Track>
          <Slider.Thumb
            aria-label={t.playersSliderLabel}
            className="border-primary bg-secondary focus-visible:ring-primary dark:border-dark-bg dark:bg-secondary dark:focus-visible:ring-secondary block h-7 w-7 rounded-full border-2 shadow-sm transition-transform focus-visible:ring-2 focus-visible:ring-offset-2 focus-visible:outline-none motion-reduce:transition-none"
          />
        </Slider.Root>

        <div className="text-ink-secondary dark:text-dark-ink-muted relative h-4 w-full font-mono text-xs font-semibold tabular-nums">
          {ticks.map((tick) => {
            if (tick === minPlayers) {
              return (
                <span
                  key={tick}
                  className="absolute top-0 left-0 translate-x-0"
                >
                  {tick}
                </span>
              );
            }

            if (tick === maxPlayers) {
              return (
                <span key={tick} className="absolute top-0 right-0">
                  {tick}
                </span>
              );
            }

            const percent = ((tick - minPlayers) / range) * 100;

            return (
              <span
                key={tick}
                style={{ left: `${percent}%` }}
                className="absolute top-0 -translate-x-1/2"
              >
                {tick}
              </span>
            );
          })}
        </div>
      </div>

      <div className="grid grid-cols-5 gap-2">
        {PLAYER_PRESETS.map((preset) => {
          const isSelected = playerCount === preset;

          return (
            <button
              key={preset}
              type="button"
              aria-pressed={isSelected}
              onClick={() => onChangeCount(preset)}
              className={
                isSelected
                  ? 'border-primary bg-primary text-secondary dark:border-secondary dark:bg-secondary dark:text-primary min-h-[44px] rounded-xl border font-mono text-sm font-bold tabular-nums transition-colors motion-reduce:transition-none'
                  : 'border-border-subtle bg-surface-subtle text-ink-primary hover:border-primary/40 dark:border-dark-border dark:bg-dark-surface-elevated dark:text-dark-ink dark:hover:border-dark-ink-muted min-h-[44px] rounded-xl border font-mono text-sm font-bold tabular-nums transition-colors motion-reduce:transition-none'
              }
            >
              {preset}
            </button>
          );
        })}
      </div>
    </section>
  );
}
