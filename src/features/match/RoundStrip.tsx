import { type KeyboardEvent, useRef, useState } from 'react';
import type { Round } from '@/domain';
import { cn } from '@/shared/lib/cn';
import { MAX_TARGET_ROUNDS } from '@/state';

export interface RoundStripProps {
  readonly rounds: readonly Round[];
  readonly currentRoundIndex: number;
  readonly onSelectRound: (index: number) => void;
  readonly onPrevRound: () => void;
  readonly onNextRound: () => void;
  readonly onExtendRounds: () => void;
}

export function RoundStrip({
  rounds,
  currentRoundIndex,
  onSelectRound,
  onPrevRound,
  onNextRound,
  onExtendRounds,
}: RoundStripProps) {
  const [pickerOpen, setPickerOpen] = useState(false);
  const pickerToggleRef = useRef<HTMLButtonElement | null>(null);
  const roundButtonMapRef = useRef<Map<number, HTMLButtonElement>>(new Map());

  const totalRounds = rounds.length;
  const isFirstRound = currentRoundIndex <= 0;
  const isFinalRound = totalRounds > 0 && currentRoundIndex >= totalRounds - 1;
  const canExtend = totalRounds < MAX_TARGET_ROUNDS;

  const handlePickerKeyDown = (
    event: KeyboardEvent<HTMLButtonElement>,
    index: number,
  ) => {
    if (event.key === 'Escape') {
      event.preventDefault();
      setPickerOpen(false);
      pickerToggleRef.current?.focus();

      return;
    }

    if (rounds.length === 0) {
      return;
    }

    let targetIndex: number | null = null;

    if (event.key === 'ArrowRight') {
      targetIndex = (index + 1) % rounds.length;
    } else if (event.key === 'ArrowLeft') {
      targetIndex = (index - 1 + rounds.length) % rounds.length;
    } else if (event.key === 'Home') {
      targetIndex = 0;
    } else if (event.key === 'End') {
      targetIndex = rounds.length - 1;
    }

    if (targetIndex === null) {
      return;
    }

    event.preventDefault();
    const targetRound = rounds[targetIndex];

    if (!targetRound) {
      return;
    }

    onSelectRound(targetRound.roundIndex);
    roundButtonMapRef.current.get(targetRound.roundIndex)?.focus();
  };

  return (
    <section aria-label="試合ラウンド切替" className="flex flex-col gap-2.5">
      <div className="flex items-center justify-between gap-2">
        <button
          type="button"
          onClick={onPrevRound}
          disabled={isFirstRound}
          aria-label="前の試合"
          className="border-border-subtle bg-surface-card text-ink-primary hover:bg-surface-subtle inline-flex h-11 min-h-[44px] w-11 min-w-[44px] shrink-0 items-center justify-center rounded-xl border text-sm font-bold transition-transform duration-150 active:scale-95 disabled:cursor-not-allowed disabled:opacity-40 motion-reduce:transition-none motion-reduce:active:scale-100"
        >
          ◀
        </button>

        <h1 className="min-w-0 flex-1">
          <button
            ref={pickerToggleRef}
            type="button"
            onClick={() => setPickerOpen((prev) => !prev)}
            aria-expanded={pickerOpen}
            aria-controls={pickerOpen ? 'round-number-picker' : undefined}
            className="hover:bg-surface-subtle/70 mx-auto flex min-h-[44px] min-w-[44px] flex-col items-center justify-center gap-1 rounded-xl px-3 py-1 transition-colors duration-150 motion-reduce:transition-none"
          >
            <span className="flex flex-wrap items-baseline justify-center gap-1.5">
              <span className="text-ink-primary text-xl font-bold whitespace-nowrap tabular-nums">
                第 {currentRoundIndex + 1} 試合
              </span>
              <span className="text-ink-secondary text-xs font-normal whitespace-nowrap tabular-nums">
                / 全{totalRounds}試合
              </span>
              {isFinalRound ? (
                <span className="bg-resting-bg text-resting-ink inline-flex items-center rounded-full px-2 py-0.5 text-[11px] font-bold whitespace-nowrap">
                  最終試合
                </span>
              ) : null}
            </span>

            <span
              className="flex max-w-[180px] flex-wrap items-center justify-center gap-1"
              aria-hidden="true"
            >
              {rounds.map((round) => {
                const isActive = round.roundIndex === currentRoundIndex;
                const isScored = round.matches.some(
                  (match) => match.score !== undefined,
                );

                return (
                  <span
                    key={round.roundIndex}
                    className={cn(
                      'h-1.5 w-1.5 rounded-full transition-colors duration-150',
                      isActive
                        ? 'bg-primary'
                        : isScored
                          ? 'bg-success/65'
                          : 'bg-border-subtle',
                    )}
                  />
                );
              })}
            </span>
          </button>
        </h1>

        {isFinalRound && canExtend ? (
          <button
            key="extend-rounds"
            type="button"
            onClick={onExtendRounds}
            aria-label="+5試合追加"
            className="bg-primary-subtle text-primary hover:bg-primary-subtle/80 inline-flex min-h-[44px] min-w-[44px] shrink-0 items-center justify-center rounded-xl px-3 text-sm font-bold whitespace-nowrap tabular-nums transition-transform duration-150 active:scale-95 motion-reduce:transition-none motion-reduce:active:scale-100"
          >
            +5試合追加
          </button>
        ) : (
          <button
            key="next-round"
            type="button"
            onClick={(event) => {
              const willReachFinalRound =
                totalRounds > 0 && currentRoundIndex + 1 >= totalRounds - 1;
              const hadFocus = document.activeElement === event.currentTarget;

              if (willReachFinalRound && hadFocus) {
                pickerToggleRef.current?.focus();
              }

              onNextRound();
            }}
            disabled={isFinalRound}
            aria-label="次の試合"
            className="bg-primary-subtle text-primary hover:bg-primary-subtle/80 inline-flex min-h-[44px] min-w-[44px] shrink-0 items-center justify-center rounded-xl px-3.5 text-sm font-bold whitespace-nowrap transition-transform duration-150 active:scale-95 disabled:cursor-not-allowed disabled:opacity-40 motion-reduce:transition-none motion-reduce:active:scale-100"
          >
            次の試合 ▶
          </button>
        )}
      </div>

      {pickerOpen ? (
        <div
          id="round-number-picker"
          role="group"
          aria-label="試合番号一覧"
          className="border-border-subtle bg-surface-card flex items-center gap-1.5 overflow-x-auto rounded-2xl border p-2"
        >
          {rounds.map((round, index) => {
            const isSelected = round.roundIndex === currentRoundIndex;
            const hasRecordedScore = round.matches.some(
              (match) => match.score !== undefined,
            );

            return (
              <button
                key={round.roundIndex}
                ref={(node) => {
                  if (node) {
                    roundButtonMapRef.current.set(round.roundIndex, node);
                  } else {
                    roundButtonMapRef.current.delete(round.roundIndex);
                  }
                }}
                type="button"
                aria-pressed={isSelected}
                aria-label={
                  hasRecordedScore
                    ? `第${round.roundIndex + 1}試合（記録済）`
                    : `第${round.roundIndex + 1}試合`
                }
                onClick={() => {
                  onSelectRound(round.roundIndex);
                  setPickerOpen(false);
                  pickerToggleRef.current?.focus();
                }}
                onKeyDown={(event) => handlePickerKeyDown(event, index)}
                className={cn(
                  'relative inline-flex h-11 min-h-[44px] min-w-[44px] shrink-0 items-center justify-center rounded-full border px-3 font-mono text-sm font-bold tabular-nums transition-colors duration-150 motion-reduce:transition-none',
                  isSelected
                    ? 'border-primary bg-primary text-surface-card'
                    : 'border-border-subtle bg-surface-subtle text-ink-primary hover:bg-border-subtle/60',
                )}
              >
                <span>{round.roundIndex + 1}</span>
                {hasRecordedScore ? (
                  <span
                    aria-hidden="true"
                    className={cn(
                      'ml-1 h-1.5 w-1.5 rounded-full',
                      isSelected ? 'bg-surface-card' : 'bg-success',
                    )}
                  />
                ) : null}
              </button>
            );
          })}
        </div>
      ) : null}
    </section>
  );
}
