import { Minus, Plus } from 'lucide-react';

const PLAYER_PRESETS = [4, 6, 8, 12, 16] as const;

export interface PlayerCountSectionProps {
  readonly playerCount: number;
  readonly activeCount: number;
  readonly minRequiredPlayers: number;
  readonly maxPlayers: number;
  readonly onChangeCount: (count: number) => void;
}

export function PlayerCountSection({
  playerCount,
  activeCount,
  minRequiredPlayers,
  maxPlayers,
  onChangeCount,
}: PlayerCountSectionProps) {
  return (
    <div className="flex flex-col gap-3.5 p-4">
      <div className="flex items-center justify-between gap-3">
        <div className="flex flex-col gap-1">
          <span className="text-ink-primary text-base font-bold">参加人数</span>
          {activeCount !== playerCount ? (
            <span className="bg-resting-bg text-resting-ink inline-flex w-fit items-center rounded-full px-2.5 py-0.5 text-xs font-semibold tabular-nums">
              {`参加中 ${activeCount}名 / 全${playerCount}名`}
            </span>
          ) : null}
        </div>

        <div className="flex shrink-0 items-center gap-2">
          <button
            type="button"
            aria-label="参加人数を減らす"
            disabled={playerCount <= minRequiredPlayers}
            onClick={() =>
              onChangeCount(Math.max(minRequiredPlayers, playerCount - 1))
            }
            className="bg-surface-subtle text-ink-primary hover:bg-border-subtle/60 inline-flex min-h-[44px] min-w-[44px] items-center justify-center rounded-xl transition-transform active:scale-[0.96] disabled:cursor-not-allowed disabled:opacity-40 motion-reduce:transition-none motion-reduce:active:scale-100"
          >
            <Minus className="h-5 w-5" aria-hidden="true" />
          </button>

          <span className="text-ink-primary min-w-[72px] text-center font-mono text-2xl font-bold tabular-nums">
            {`${playerCount}名`}
          </span>

          <button
            type="button"
            aria-label="参加人数を増やす"
            disabled={playerCount >= maxPlayers}
            onClick={() => onChangeCount(Math.min(maxPlayers, playerCount + 1))}
            className="bg-surface-subtle text-ink-primary hover:bg-border-subtle/60 inline-flex min-h-[44px] min-w-[44px] items-center justify-center rounded-xl transition-transform active:scale-[0.96] disabled:cursor-not-allowed disabled:opacity-40 motion-reduce:transition-none motion-reduce:active:scale-100"
          >
            <Plus className="h-5 w-5" aria-hidden="true" />
          </button>
        </div>
      </div>

      <div
        role="group"
        aria-label="参加人数クイック選択"
        className="grid grid-cols-5 gap-2"
      >
        {PLAYER_PRESETS.map((preset) => {
          const isSelected = playerCount === preset;
          const isDisabled = preset < minRequiredPlayers || preset > maxPlayers;

          return (
            <button
              key={preset}
              type="button"
              disabled={isDisabled}
              aria-pressed={isSelected}
              onClick={() => onChangeCount(preset)}
              className={
                isSelected
                  ? 'bg-primary-subtle text-primary inline-flex min-h-[44px] min-w-[44px] items-center justify-center rounded-full font-mono text-sm font-bold tabular-nums transition-colors motion-reduce:transition-none'
                  : 'bg-surface-subtle text-ink-secondary hover:text-ink-primary inline-flex min-h-[44px] min-w-[44px] items-center justify-center rounded-full font-mono text-sm font-semibold tabular-nums transition-colors disabled:cursor-not-allowed disabled:opacity-40 motion-reduce:transition-none'
              }
            >
              {preset}
            </button>
          );
        })}
      </div>
    </div>
  );
}
