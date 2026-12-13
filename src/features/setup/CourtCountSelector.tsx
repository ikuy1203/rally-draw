import { AlertTriangle } from 'lucide-react';
import { ALL_COURT_IDS, type CourtId } from '@/domain';

const COURT_COUNT_OPTIONS = [1, 2, 3, 4, 5, 6] as const;

export interface CourtCountSelectorProps {
  readonly courtIds: readonly CourtId[];
  readonly effectiveCourts: readonly CourtId[];
  readonly activeCount: number;
  readonly minRequiredPlayers: number;
  readonly maxPlayableCourts: number;
  readonly onSelectCourtCount: (courtCount: number) => void;
}

export function CourtCountSelector({
  courtIds,
  effectiveCourts,
  activeCount,
  minRequiredPlayers,
  maxPlayableCourts,
  onSelectCourtCount,
}: CourtCountSelectorProps) {
  const selectedCourtCount =
    courtIds.length <= 0 ? 0 : Math.min(ALL_COURT_IDS.length, courtIds.length);
  const playersNeeded = Math.max(0, minRequiredPlayers - activeCount);

  return (
    <div className="flex flex-col gap-3 p-4">
      <div className="flex items-center justify-between gap-2">
        <span className="text-ink-primary text-base font-bold">コート数</span>
        {maxPlayableCourts > 0 ? (
          <span className="text-ink-secondary text-xs tabular-nums">
            {`${activeCount}名なら最大${maxPlayableCourts}面で同時進行`}
          </span>
        ) : (
          <span className="text-danger text-xs font-semibold tabular-nums">
            {`最低${minRequiredPlayers}名必要`}
          </span>
        )}
      </div>

      <div
        role="group"
        aria-label="コート数選択"
        className="grid grid-cols-3 gap-2 sm:grid-cols-6"
      >
        {COURT_COUNT_OPTIONS.map((count) => {
          const isSelected = count === selectedCourtCount;

          return (
            <button
              key={count}
              type="button"
              aria-pressed={isSelected}
              onClick={() => onSelectCourtCount(count)}
              className={
                isSelected
                  ? 'bg-primary text-surface-card inline-flex min-h-[44px] min-w-[44px] items-center justify-center rounded-xl px-3 py-2 text-sm font-bold tabular-nums transition-colors motion-reduce:transition-none'
                  : 'bg-surface-subtle text-ink-primary hover:bg-border-subtle/60 inline-flex min-h-[44px] min-w-[44px] items-center justify-center rounded-xl px-3 py-2 text-sm font-semibold tabular-nums transition-colors motion-reduce:transition-none'
              }
            >
              {`${count}面`}
            </button>
          );
        })}
      </div>

      {selectedCourtCount > maxPlayableCourts && effectiveCourts.length > 0 ? (
        <p className="bg-resting-bg text-resting-ink rounded-xl px-3 py-2 text-xs font-semibold tabular-nums">
          {`${effectiveCourts.length}面で編成されます`}
        </p>
      ) : null}

      {playersNeeded > 0 ? (
        <div
          role="alert"
          className="border-danger/30 bg-danger/10 text-danger flex items-center gap-2 rounded-xl border px-3 py-2.5 text-xs font-semibold tabular-nums"
        >
          <AlertTriangle className="h-4 w-4 shrink-0" aria-hidden="true" />
          <span>{`試合開始にはあと${playersNeeded}名の参加者が必要です`}</span>
        </div>
      ) : null}
    </div>
  );
}
