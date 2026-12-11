import { type KeyboardEvent, useRef } from 'react';
import { ChevronLeft, ChevronRight, Plus, Shuffle } from 'lucide-react';
import type { Round } from '@/domain';
import { cn } from '@/shared/lib/cn';
import { MAX_TARGET_ROUNDS, type Translations } from '@/state';

interface RoundStripProps {
  readonly rounds: readonly Round[];
  readonly currentRoundIndex: number;
  readonly onSelectRound: (index: number) => void;
  readonly onPrevRound: () => void;
  readonly onNextRound: () => void;
  readonly onExtendRounds: () => void;
  readonly onReshuffle: () => void;
  readonly t: Translations['match'];
}

export function RoundStrip({
  rounds,
  currentRoundIndex,
  onSelectRound,
  onPrevRound,
  onNextRound,
  onExtendRounds,
  onReshuffle,
  t,
}: RoundStripProps) {
  const tabRefs = useRef<Map<number, HTMLButtonElement>>(new Map());
  const totalRounds = rounds.length;
  const isFirstRound = currentRoundIndex <= 0;
  const isFinalRound = totalRounds > 0 && currentRoundIndex >= totalRounds - 1;
  const canExtend = totalRounds < MAX_TARGET_ROUNDS;

  const handleTabKeyDown = (
    event: KeyboardEvent<HTMLButtonElement>,
    index: number,
  ) => {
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
    tabRefs.current.get(targetRound.roundIndex)?.focus();
  };

  return (
    <section
      aria-label={t.title}
      className="border-border-subtle bg-surface-card dark:border-dark-border dark:bg-dark-card flex flex-col gap-3 rounded-lg border p-3"
    >
      <div
        role="tablist"
        aria-label={t.title}
        className="flex items-center gap-2 overflow-x-auto py-1"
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
                  tabRefs.current.set(round.roundIndex, node);
                } else {
                  tabRefs.current.delete(round.roundIndex);
                }
              }}
              id={`round-tab-${round.roundIndex}`}
              type="button"
              role="tab"
              aria-controls="round-tabpanel"
              aria-selected={isSelected}
              tabIndex={isSelected ? 0 : -1}
              onClick={() => onSelectRound(round.roundIndex)}
              onKeyDown={(event) => handleTabKeyDown(event, index)}
              className={cn(
                'text-label-md inline-flex min-h-[44px] shrink-0 items-center gap-2 rounded-full border px-4 py-2 font-semibold transition-colors duration-150 motion-reduce:transition-none',
                isSelected
                  ? 'border-primary bg-primary text-secondary dark:border-secondary dark:bg-secondary dark:text-dark-bg'
                  : 'border-border-subtle bg-surface-subtle text-ink-primary hover:bg-border-subtle/60 dark:border-dark-border dark:bg-dark-surface-elevated dark:text-dark-ink dark:hover:bg-dark-border',
              )}
            >
              <span className="tabular-nums">
                {t.formatRoundTab(round.roundIndex + 1)}
              </span>
              {hasRecordedScore ? (
                <span
                  aria-hidden="true"
                  className={cn(
                    'h-2 w-2 rounded-full',
                    isSelected
                      ? 'bg-secondary dark:bg-dark-bg'
                      : 'bg-success dark:bg-emerald-400',
                  )}
                />
              ) : null}
            </button>
          );
        })}
      </div>

      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap items-center gap-2">
          <span className="text-label-md text-ink-primary dark:text-dark-ink font-mono font-bold tabular-nums">
            {t.formatRoundStatus(currentRoundIndex + 1, totalRounds)}
          </span>
          {isFinalRound ? (
            <span
              role="status"
              className="bg-resting-bg text-resting-ink text-label-sm inline-flex items-center rounded-full border border-amber-300 px-2.5 py-0.5 font-semibold dark:border-amber-700/70 dark:bg-amber-950/60 dark:text-amber-200"
            >
              {t.finalRoundReached}
            </span>
          ) : null}
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={onPrevRound}
            disabled={isFirstRound}
            aria-label={t.prevRound}
            className="border-border-subtle bg-surface-subtle text-ink-primary text-label-md hover:bg-border-subtle/60 dark:border-dark-border dark:bg-dark-surface-elevated dark:text-dark-ink dark:hover:bg-dark-border inline-flex min-h-[44px] items-center gap-1 rounded-md border px-3 py-2 font-semibold transition-colors duration-150 disabled:cursor-not-allowed disabled:opacity-45 motion-reduce:transition-none"
          >
            <ChevronLeft className="h-4 w-4 shrink-0" aria-hidden="true" />
            <span>{t.prevRound}</span>
          </button>

          <button
            type="button"
            onClick={onNextRound}
            disabled={isFinalRound}
            aria-label={t.nextRound}
            className="border-primary bg-primary text-secondary text-label-md hover:bg-primary/90 dark:border-secondary dark:bg-secondary dark:text-dark-bg dark:hover:bg-secondary/90 inline-flex min-h-[44px] items-center gap-1 rounded-md border px-3 py-2 font-semibold transition-colors duration-150 disabled:cursor-not-allowed disabled:opacity-45 motion-reduce:transition-none"
          >
            <span>{t.nextRound}</span>
            <ChevronRight className="h-4 w-4 shrink-0" aria-hidden="true" />
          </button>
        </div>
      </div>

      <div className="border-border-subtle dark:border-dark-border flex flex-col gap-1.5 border-t pt-2.5">
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={onExtendRounds}
            disabled={!canExtend}
            className="border-border-subtle bg-surface-card text-ink-primary text-label-md hover:bg-surface-subtle dark:border-dark-border dark:bg-dark-surface-elevated dark:text-dark-ink dark:hover:bg-dark-border inline-flex min-h-[44px] items-center gap-1.5 rounded-md border px-3.5 py-2 font-semibold transition-colors duration-150 disabled:cursor-not-allowed disabled:opacity-45 motion-reduce:transition-none"
          >
            <Plus className="h-4 w-4 shrink-0" aria-hidden="true" />
            <span>{t.extendRounds}</span>
          </button>

          <button
            type="button"
            onClick={onReshuffle}
            title={t.reshuffleHint}
            className="border-border-subtle bg-surface-card text-ink-primary text-label-md hover:bg-surface-subtle dark:border-dark-border dark:bg-dark-surface-elevated dark:text-dark-ink dark:hover:bg-dark-border inline-flex min-h-[44px] items-center gap-1.5 rounded-md border px-3.5 py-2 font-semibold transition-colors duration-150 motion-reduce:transition-none"
          >
            <Shuffle className="h-4 w-4 shrink-0" aria-hidden="true" />
            <span>{t.reshuffle}</span>
          </button>
        </div>
        <p className="text-body-sm text-ink-secondary dark:text-dark-ink-muted leading-snug">
          {t.reshuffleHint}
        </p>
      </div>
    </section>
  );
}
