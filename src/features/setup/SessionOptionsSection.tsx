import { useId, useState } from 'react';
import * as Switch from '@radix-ui/react-switch';
import { Minus, Plus, RotateCcw } from 'lucide-react';
import type { Translations } from '@/state';

const TIMER_PRESET_MINUTES = [5, 7, 10, 12] as const;

interface SessionOptionsSectionProps {
  readonly targetRounds: number;
  readonly minTargetRounds: number;
  readonly maxTargetRounds: number;
  readonly timerSeconds: number;
  readonly balanceTiers: boolean;
  readonly t: Translations['setup'];
  readonly resetConfirmLabel: string;
  readonly cancelLabel: string;
  readonly onChangeRounds: (rounds: number) => void;
  readonly onChangeTimer: (seconds: number) => void;
  readonly onToggleBalanceTiers: (balance: boolean) => void;
  readonly onResetSession: () => void;
}

function formatTimerClock(seconds: number): string {
  const safeSeconds = Math.max(0, Math.floor(seconds));
  const mins = Math.floor(safeSeconds / 60);
  const secs = safeSeconds % 60;

  return `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
}

export function SessionOptionsSection({
  targetRounds,
  minTargetRounds,
  maxTargetRounds,
  timerSeconds,
  balanceTiers,
  t,
  resetConfirmLabel,
  cancelLabel,
  onChangeRounds,
  onChangeTimer,
  onToggleBalanceTiers,
  onResetSession,
}: SessionOptionsSectionProps) {
  const [confirmingReset, setConfirmingReset] = useState(false);
  const balanceSwitchId = useId();

  return (
    <section
      aria-labelledby="setup-options-heading"
      className="border-border-subtle bg-surface-card dark:border-dark-border dark:bg-dark-card flex flex-col gap-4 rounded-2xl border p-4"
    >
      <h2
        id="setup-options-heading"
        className="text-ink-primary dark:text-dark-ink text-lg font-bold"
      >
        {t.sessionSettingsTitle}
      </h2>

      <div className="flex items-center justify-between gap-3">
        <div className="flex flex-col gap-0.5">
          <span className="text-ink-primary dark:text-dark-ink text-sm font-semibold">
            {t.targetRoundsLabel}
          </span>
          <span className="text-ink-secondary dark:text-dark-ink-muted text-xs">
            {t.targetRoundsHint}
          </span>
        </div>

        <div className="flex items-center gap-2">
          <button
            type="button"
            aria-label={t.decreaseRounds}
            disabled={targetRounds <= minTargetRounds}
            onClick={() =>
              onChangeRounds(Math.max(minTargetRounds, targetRounds - 1))
            }
            className="border-border-subtle bg-surface-subtle text-ink-primary hover:border-primary/40 dark:border-dark-border dark:bg-dark-surface-elevated dark:text-dark-ink dark:hover:border-dark-ink-muted inline-flex min-h-[44px] min-w-[44px] items-center justify-center rounded-xl border transition-transform active:scale-[0.96] disabled:cursor-not-allowed disabled:opacity-40 motion-reduce:transition-none motion-reduce:active:scale-100"
          >
            <Minus className="h-5 w-5" aria-hidden="true" />
          </button>

          <span className="text-ink-primary dark:text-dark-ink min-w-[68px] text-center font-mono text-base font-bold tabular-nums">
            {t.formatRoundsCount(targetRounds)}
          </span>

          <button
            type="button"
            aria-label={t.increaseRounds}
            disabled={targetRounds >= maxTargetRounds}
            onClick={() =>
              onChangeRounds(
                Math.min(
                  maxTargetRounds,
                  Math.max(minTargetRounds, targetRounds + 1),
                ),
              )
            }
            className="border-border-subtle bg-surface-subtle text-ink-primary hover:border-primary/40 dark:border-dark-border dark:bg-dark-surface-elevated dark:text-dark-ink dark:hover:border-dark-ink-muted inline-flex min-h-[44px] min-w-[44px] items-center justify-center rounded-xl border transition-transform active:scale-[0.96] disabled:cursor-not-allowed disabled:opacity-40 motion-reduce:transition-none motion-reduce:active:scale-100"
          >
            <Plus className="h-5 w-5" aria-hidden="true" />
          </button>
        </div>
      </div>

      <hr className="border-border-subtle dark:border-dark-border" />

      <div className="flex flex-col gap-2">
        <div className="flex items-center justify-between gap-2">
          <span className="text-ink-primary dark:text-dark-ink text-sm font-semibold">
            {t.timerDurationLabel}
          </span>
          <span className="text-ink-primary dark:text-dark-ink font-mono text-base font-bold tabular-nums">
            {formatTimerClock(timerSeconds)}
          </span>
        </div>

        <div className="grid grid-cols-4 gap-2">
          {TIMER_PRESET_MINUTES.map((minutes) => {
            const presetSeconds = minutes * 60;
            const isSelected = timerSeconds === presetSeconds;

            return (
              <button
                key={minutes}
                type="button"
                aria-pressed={isSelected}
                onClick={() => onChangeTimer(presetSeconds)}
                className={
                  isSelected
                    ? 'border-primary bg-primary text-secondary dark:border-secondary dark:bg-secondary dark:text-primary min-h-[44px] rounded-xl border font-mono text-xs font-bold tabular-nums transition-colors motion-reduce:transition-none'
                    : 'border-border-subtle bg-surface-subtle text-ink-primary hover:border-primary/40 dark:border-dark-border dark:bg-dark-surface-elevated dark:text-dark-ink dark:hover:border-dark-ink-muted min-h-[44px] rounded-xl border font-mono text-xs font-bold tabular-nums transition-colors motion-reduce:transition-none'
                }
              >
                {t.formatTimerMinutes(minutes)}
              </button>
            );
          })}
        </div>
      </div>

      <hr className="border-border-subtle dark:border-dark-border" />

      <div className="flex items-center justify-between gap-3">
        <div className="flex flex-col gap-0.5">
          <label
            htmlFor={balanceSwitchId}
            className="text-ink-primary dark:text-dark-ink cursor-pointer text-sm font-semibold"
          >
            {t.balanceTiersLabel}
          </label>
          <span className="text-ink-secondary dark:text-dark-ink-muted text-xs">
            {t.balanceTiersHint}
          </span>
        </div>

        <Switch.Root
          id={balanceSwitchId}
          checked={balanceTiers}
          onCheckedChange={onToggleBalanceTiers}
          className="group focus-visible:ring-primary dark:focus-visible:ring-secondary inline-flex min-h-[44px] min-w-[52px] shrink-0 cursor-pointer items-center justify-center rounded-full focus-visible:ring-2 focus-visible:outline-none"
        >
          <span className="bg-border-subtle group-data-[state=checked]:bg-primary dark:bg-dark-surface-elevated dark:group-data-[state=checked]:bg-secondary flex h-7 w-12 items-center rounded-full p-0.5 transition-colors motion-reduce:transition-none">
            <Switch.Thumb className="bg-surface-card dark:bg-dark-ink dark:data-[state=checked]:bg-primary block h-6 w-6 rounded-full shadow-sm transition-transform data-[state=checked]:translate-x-5 motion-reduce:transition-none" />
          </span>
        </Switch.Root>
      </div>

      <hr className="border-border-subtle dark:border-dark-border" />

      {confirmingReset ? (
        <div
          role="region"
          aria-label={t.resetSessionCta}
          className="border-danger/40 flex flex-col gap-3 rounded-xl border bg-red-50 p-3 dark:border-red-500/50 dark:bg-red-950/40"
        >
          <p className="text-danger text-xs font-semibold dark:text-red-200">
            {t.confirmResetSession}
          </p>
          <div className="grid grid-cols-2 gap-2">
            <button
              type="button"
              onClick={() => setConfirmingReset(false)}
              className="border-border-subtle bg-surface-card text-ink-primary hover:border-primary/40 dark:border-dark-border dark:bg-dark-card dark:text-dark-ink min-h-[44px] rounded-xl border px-3 py-2 text-xs font-bold transition-colors motion-reduce:transition-none"
            >
              {cancelLabel}
            </button>
            <button
              type="button"
              onClick={() => {
                onResetSession();
                setConfirmingReset(false);
              }}
              className="bg-danger min-h-[44px] rounded-xl px-3 py-2 text-xs font-bold text-white transition-colors hover:bg-red-800 motion-reduce:transition-none dark:bg-red-700 dark:hover:bg-red-600"
            >
              {resetConfirmLabel}
            </button>
          </div>
        </div>
      ) : (
        <button
          type="button"
          onClick={() => setConfirmingReset(true)}
          className="border-danger/40 text-danger inline-flex min-h-[44px] w-full items-center justify-center gap-2 rounded-xl border bg-red-50/70 px-4 py-2.5 text-sm font-semibold transition-colors hover:bg-red-100 motion-reduce:transition-none dark:border-red-500/40 dark:bg-red-950/30 dark:text-red-300 dark:hover:bg-red-950/60"
        >
          <RotateCcw className="h-4 w-4" aria-hidden="true" />
          <span>{t.resetSessionCta}</span>
        </button>
      )}
    </section>
  );
}
