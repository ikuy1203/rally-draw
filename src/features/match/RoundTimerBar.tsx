import type { RefObject } from 'react';
import { AlertTriangle, Clock, Pause, Play, RotateCcw, X } from 'lucide-react';
import { cn } from '@/shared/lib/cn';
import { unlockTimerAudio } from '@/shared/lib/timerAudio';
import { useSessionStore } from '@/state';

function formatCountdown(totalSeconds: number): string {
  const safeSeconds = Math.max(0, Math.floor(totalSeconds));
  const minutes = Math.floor(safeSeconds / 60);
  const seconds = safeSeconds % 60;

  return `${String(minutes).padStart(2, '0')}:${String(seconds).padStart(2, '0')}`;
}

export interface RoundTimerBarProps {
  readonly returnFocusRef?: RefObject<HTMLElement | null>;
}

export function RoundTimerBar({ returnFocusRef }: RoundTimerBarProps) {
  const timerRemainingSeconds = useSessionStore((s) => s.timerRemainingSeconds);
  const timerRunning = useSessionStore((s) => s.timerRunning);
  const startTimer = useSessionStore((s) => s.startTimer);
  const pauseTimer = useSessionStore((s) => s.pauseTimer);
  const resetTimer = useSessionStore((s) => s.resetTimer);
  const setTimerEnabled = useSessionStore((s) => s.setTimerEnabled);

  const isTimeUp = timerRemainingSeconds === 0;

  return (
    <section
      aria-label="試合タイマー"
      className="border-border-subtle bg-surface-card flex flex-col gap-2 rounded-2xl border px-2.5 py-2 sm:px-3.5"
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex shrink-0 items-center gap-1.5 sm:gap-2">
          <Clock
            className="text-ink-secondary h-4 w-4 shrink-0"
            aria-hidden="true"
          />
          <span
            data-testid="timer-display"
            className={cn(
              'font-mono text-base font-bold whitespace-nowrap tabular-nums min-[360px]:text-lg',
              isTimeUp ? 'text-danger' : 'text-ink-primary',
            )}
          >
            {formatCountdown(timerRemainingSeconds)}
          </span>
        </div>

        <div className="ml-auto flex shrink-0 items-center gap-1 sm:gap-1.5">
          <button
            type="button"
            onClick={() => {
              if (timerRunning) {
                pauseTimer();
              } else {
                unlockTimerAudio();
                startTimer();
              }
            }}
            disabled={!timerRunning && isTimeUp}
            aria-label={timerRunning ? '一時停止' : '開始'}
            className={cn(
              'inline-flex min-h-[44px] min-w-[44px] shrink-0 items-center justify-center gap-1 rounded-xl px-2.5 text-xs font-bold whitespace-nowrap transition-transform duration-150 active:scale-95 disabled:cursor-not-allowed disabled:opacity-40 motion-reduce:transition-none motion-reduce:active:scale-100 sm:px-3',
              timerRunning
                ? 'bg-primary-subtle text-primary hover:bg-primary-subtle/80'
                : 'bg-primary text-surface-card hover:bg-primary/90',
            )}
          >
            {timerRunning ? (
              <Pause className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
            ) : (
              <Play className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
            )}
            <span>{timerRunning ? '一時停止' : '開始'}</span>
          </button>

          <button
            type="button"
            onClick={() => resetTimer()}
            aria-label="リセット"
            className="border-border-subtle bg-surface-subtle text-ink-primary hover:bg-border-subtle/60 inline-flex min-h-[44px] min-w-[44px] shrink-0 items-center justify-center gap-1 rounded-xl border px-2 text-xs font-semibold whitespace-nowrap transition-transform duration-150 active:scale-95 motion-reduce:transition-none motion-reduce:active:scale-100 sm:px-2.5"
          >
            <RotateCcw className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
            <span>リセット</span>
          </button>

          <button
            type="button"
            onClick={() => {
              returnFocusRef?.current?.focus();
              setTimerEnabled(false);
            }}
            aria-label="タイマーを隠す"
            className="text-ink-secondary hover:bg-surface-subtle hover:text-ink-primary inline-flex h-11 min-h-[44px] w-11 min-w-[44px] shrink-0 items-center justify-center rounded-full transition-colors duration-150"
          >
            <X className="h-4 w-4" aria-hidden="true" />
          </button>
        </div>
      </div>

      {isTimeUp ? (
        <div
          role="alert"
          className="bg-danger flex items-center gap-2 rounded-xl px-3 py-2 text-xs font-bold text-white"
        >
          <AlertTriangle className="h-4 w-4 shrink-0" aria-hidden="true" />
          <span>時間終了！次の試合へ進みましょう</span>
        </div>
      ) : null}
    </section>
  );
}
