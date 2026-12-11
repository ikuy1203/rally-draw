import { AlertTriangle, Clock, Pause, Play, RotateCcw } from 'lucide-react';
import { cn } from '@/shared/lib/cn';
import { unlockTimerAudio } from '@/shared/lib/timerAudio';
import { type Translations, useSessionStore } from '@/state';

interface RoundTimerBarProps {
  readonly t: Translations['match'];
}

function formatCountdown(totalSeconds: number): string {
  const safeSeconds = Math.max(0, Math.floor(totalSeconds));
  const minutes = Math.floor(safeSeconds / 60);
  const seconds = safeSeconds % 60;

  return `${String(minutes).padStart(2, '0')}:${String(seconds).padStart(2, '0')}`;
}

export function RoundTimerBar({ t }: RoundTimerBarProps) {
  const timerRemainingSeconds = useSessionStore((s) => s.timerRemainingSeconds);
  const timerRunning = useSessionStore((s) => s.timerRunning);
  const configTimerSeconds = useSessionStore((s) => s.config.timerSeconds);
  const startTimer = useSessionStore((s) => s.startTimer);
  const pauseTimer = useSessionStore((s) => s.pauseTimer);
  const resetTimer = useSessionStore((s) => s.resetTimer);

  const isTimeUp = timerRemainingSeconds === 0;

  const presets = [
    { seconds: 300, label: t.timerPresets.m5 },
    { seconds: 420, label: t.timerPresets.m7 },
    { seconds: 600, label: t.timerPresets.m10 },
    { seconds: 720, label: t.timerPresets.m12 },
  ] as const;

  return (
    <section
      aria-label={t.timerTitle}
      className="border-border-subtle bg-surface-card dark:border-dark-border dark:bg-dark-card flex flex-col gap-2.5 rounded-lg border p-3"
    >
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-2.5">
          <span
            className="bg-surface-subtle text-ink-primary dark:bg-dark-surface-elevated dark:text-dark-ink inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-md"
            aria-hidden="true"
          >
            <Clock className="h-4 w-4" />
          </span>
          <div className="flex flex-col">
            <span className="text-label-sm text-ink-secondary dark:text-dark-ink-muted font-semibold tracking-wide">
              {t.timerRemaining}
            </span>
            <span
              data-testid="timer-display"
              className={cn(
                'text-mono-timer font-mono font-bold tabular-nums',
                isTimeUp
                  ? 'text-danger dark:text-red-400'
                  : 'text-ink-primary dark:text-dark-ink',
              )}
            >
              {formatCountdown(timerRemainingSeconds)}
            </span>
          </div>
        </div>

        <div className="flex items-center gap-2">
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
            aria-label={timerRunning ? t.timerPause : t.timerPlay}
            className={cn(
              'text-label-md inline-flex min-h-[44px] min-w-[44px] items-center justify-center gap-1.5 rounded-md px-3.5 py-2 font-bold transition-transform duration-150 active:scale-[0.97] disabled:cursor-not-allowed disabled:opacity-45 motion-reduce:transition-none motion-reduce:active:scale-100',
              timerRunning
                ? 'bg-success text-white hover:bg-emerald-800'
                : 'bg-primary text-secondary hover:bg-primary/90 dark:bg-secondary dark:text-dark-bg dark:hover:bg-secondary/90',
            )}
          >
            {timerRunning ? (
              <Pause className="h-4 w-4 shrink-0" aria-hidden="true" />
            ) : (
              <Play className="h-4 w-4 shrink-0" aria-hidden="true" />
            )}
            <span>{timerRunning ? t.timerPause : t.timerPlay}</span>
          </button>

          <button
            type="button"
            onClick={() => resetTimer()}
            aria-label={t.timerReset}
            className="border-border-subtle bg-surface-subtle text-ink-primary text-label-md hover:bg-border-subtle/60 dark:border-dark-border dark:bg-dark-surface-elevated dark:text-dark-ink dark:hover:bg-dark-border inline-flex min-h-[44px] min-w-[44px] items-center justify-center gap-1.5 rounded-md border px-3 py-2 font-semibold transition-transform duration-150 active:scale-[0.97] motion-reduce:transition-none motion-reduce:active:scale-100"
          >
            <RotateCcw className="h-4 w-4 shrink-0" aria-hidden="true" />
            <span className="sr-only sm:not-sr-only">{t.timerReset}</span>
          </button>
        </div>
      </div>

      <div className="flex flex-wrap items-center gap-2">
        {presets.map((preset) => {
          const isActivePreset =
            !timerRunning && timerRemainingSeconds === preset.seconds;
          const isConfigDefault = configTimerSeconds === preset.seconds;

          return (
            <button
              key={preset.seconds}
              type="button"
              onClick={() => resetTimer(preset.seconds)}
              aria-pressed={isActivePreset}
              className={cn(
                'text-mono-badge inline-flex min-h-[44px] items-center rounded-full border px-3.5 py-1.5 font-mono font-bold tabular-nums transition-colors duration-150 motion-reduce:transition-none',
                isActivePreset
                  ? 'border-primary bg-primary text-secondary dark:border-secondary dark:bg-secondary dark:text-dark-bg'
                  : isConfigDefault
                    ? 'border-primary/40 bg-surface-subtle text-ink-primary hover:bg-border-subtle/60 dark:border-secondary/40 dark:bg-dark-surface-elevated dark:text-dark-ink dark:hover:bg-dark-border'
                    : 'border-border-subtle bg-surface-subtle text-ink-secondary hover:bg-border-subtle/60 dark:border-dark-border dark:bg-dark-surface-elevated dark:text-dark-ink-muted dark:hover:bg-dark-border',
              )}
            >
              {preset.label}
            </button>
          );
        })}
      </div>

      {isTimeUp ? (
        <div
          role="alert"
          className="bg-danger text-label-md flex items-center gap-2 rounded-md px-3.5 py-2.5 font-bold text-white"
        >
          <AlertTriangle className="h-4 w-4 shrink-0" aria-hidden="true" />
          <span>{t.timeUpBanner}</span>
        </div>
      ) : null}
    </section>
  );
}
