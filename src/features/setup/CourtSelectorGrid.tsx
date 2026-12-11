import { AlertTriangle, CheckCircle2 } from 'lucide-react';
import { ALL_COURT_IDS, type CourtId } from '@/domain';
import type { Translations } from '@/state';

interface CourtSelectorGridProps {
  readonly courtIds: readonly CourtId[];
  readonly effectiveCourts: readonly CourtId[];
  readonly activeCount: number;
  readonly minRequiredPlayers: number;
  readonly t: Translations['setup'];
  readonly onToggleCourt: (courtId: CourtId) => void;
  readonly onSelectAll: () => void;
  readonly onSelectRecommended: () => void;
  readonly onClear: () => void;
}

export function CourtSelectorGrid({
  courtIds,
  effectiveCourts,
  activeCount,
  minRequiredPlayers,
  t,
  onToggleCourt,
  onSelectAll,
  onSelectRecommended,
  onClear,
}: CourtSelectorGridProps) {
  const playersNeeded = Math.max(0, minRequiredPlayers - activeCount);
  const selectedSet = new Set(courtIds);
  const effectiveSet = new Set(effectiveCourts);

  return (
    <section
      aria-labelledby="setup-courts-heading"
      className="border-border-subtle bg-surface-card dark:border-dark-border dark:bg-dark-card flex flex-col gap-4 rounded-2xl border p-4"
    >
      <div className="flex items-start justify-between gap-2">
        <div className="flex flex-col gap-1">
          <h2
            id="setup-courts-heading"
            className="text-ink-primary dark:text-dark-ink text-lg font-bold"
          >
            {t.courtsTitle}
          </h2>
          <p className="text-ink-secondary dark:text-dark-ink-muted text-xs">
            {t.courtsHint}
          </p>
        </div>

        <span className="border-border-subtle bg-surface-subtle text-ink-primary dark:border-dark-border dark:bg-dark-surface-elevated dark:text-dark-ink shrink-0 rounded-full border px-2.5 py-1 font-mono text-xs font-bold tabular-nums">
          {t.formatActiveCourts(effectiveCourts.length, courtIds.length)}
        </span>
      </div>

      <div className="flex flex-wrap gap-2">
        <button
          type="button"
          onClick={onSelectAll}
          className="border-border-subtle bg-surface-subtle text-ink-primary hover:border-primary/40 dark:border-dark-border dark:bg-dark-surface-elevated dark:text-dark-ink dark:hover:border-dark-ink-muted min-h-[44px] flex-1 rounded-xl border px-3 py-2 text-xs font-bold transition-colors motion-reduce:transition-none"
        >
          {t.selectAllCourts}
        </button>

        <button
          type="button"
          onClick={onSelectRecommended}
          className="border-primary bg-primary text-secondary dark:border-secondary dark:bg-secondary dark:text-primary min-h-[44px] flex-1 rounded-xl border px-3 py-2 text-xs font-bold transition-opacity hover:opacity-90 motion-reduce:transition-none"
        >
          {t.recommendedCourts}
        </button>

        <button
          type="button"
          onClick={onClear}
          className="border-border-subtle bg-surface-card text-ink-secondary hover:border-primary/40 hover:text-ink-primary dark:border-dark-border dark:bg-dark-bg dark:text-dark-ink-muted dark:hover:border-dark-ink-muted dark:hover:text-dark-ink min-h-[44px] rounded-xl border px-4 py-2 text-xs font-semibold transition-colors motion-reduce:transition-none"
        >
          {t.clearCourts}
        </button>
      </div>

      <div className="grid grid-cols-3 gap-2">
        {ALL_COURT_IDS.map((courtId) => {
          const isSelected = selectedSet.has(courtId);
          const isActive = effectiveSet.has(courtId);
          const status = isActive
            ? 'active'
            : isSelected
              ? 'standby'
              : 'unselected';

          if (status === 'active') {
            return (
              <button
                key={courtId}
                type="button"
                aria-pressed={true}
                data-court-id={courtId}
                data-court-state="active"
                onClick={() => onToggleCourt(courtId)}
                className="border-primary bg-primary dark:border-secondary dark:bg-dark-surface-elevated dark:text-dark-ink flex min-h-[76px] flex-col items-start justify-between gap-2 rounded-xl border p-2.5 text-left text-white transition-transform active:scale-[0.97] motion-reduce:transition-none motion-reduce:active:scale-100"
              >
                <div className="flex w-full items-center justify-between gap-1">
                  <span className="bg-secondary text-primary rounded-md px-2 py-0.5 font-mono text-xs font-bold tabular-nums">
                    {courtId}
                  </span>
                  <CheckCircle2
                    className="text-secondary h-4 w-4 shrink-0"
                    aria-hidden="true"
                  />
                </div>
                <span className="bg-dark-bg text-secondary rounded-full px-2 py-0.5 text-[11px] leading-tight font-semibold">
                  {t.courtActive}
                </span>
              </button>
            );
          }

          if (status === 'standby') {
            return (
              <button
                key={courtId}
                type="button"
                aria-pressed={true}
                data-court-id={courtId}
                data-court-state="standby"
                onClick={() => onToggleCourt(courtId)}
                className="bg-resting-bg text-resting-ink flex min-h-[76px] flex-col items-start justify-between gap-2 rounded-xl border border-amber-400 p-2.5 text-left transition-transform active:scale-[0.97] motion-reduce:transition-none motion-reduce:active:scale-100 dark:border-amber-500/70 dark:bg-amber-950/60 dark:text-amber-100"
              >
                <span className="bg-resting-ink text-resting-bg dark:text-dark-bg rounded-md px-2 py-0.5 font-mono text-xs font-bold tabular-nums dark:bg-amber-400">
                  {courtId}
                </span>
                <span className="text-resting-ink dark:bg-dark-card rounded-full bg-white/85 px-2 py-0.5 text-[11px] leading-tight font-semibold dark:text-amber-200">
                  {t.courtStandbyInsufficient}
                </span>
              </button>
            );
          }

          return (
            <button
              key={courtId}
              type="button"
              aria-pressed={false}
              data-court-id={courtId}
              data-court-state="unselected"
              onClick={() => onToggleCourt(courtId)}
              className="border-border-subtle bg-surface-subtle text-ink-primary hover:border-primary/40 dark:border-dark-border dark:bg-dark-bg dark:text-dark-ink-muted dark:hover:border-dark-ink-muted flex min-h-[76px] flex-col items-start justify-between gap-2 rounded-xl border p-2.5 text-left transition-transform active:scale-[0.97] motion-reduce:transition-none motion-reduce:active:scale-100"
            >
              <span className="border-border-subtle bg-surface-card text-ink-secondary dark:border-dark-border dark:bg-dark-card dark:text-dark-ink-muted rounded-md border px-2 py-0.5 font-mono text-xs font-bold tabular-nums">
                {courtId}
              </span>
              <span className="bg-surface-card text-ink-secondary dark:bg-dark-card dark:text-dark-ink-muted rounded-full px-2 py-0.5 text-[11px] leading-tight font-semibold">
                {t.courtUnselected}
              </span>
            </button>
          );
        })}
      </div>

      {courtIds.length === 0 || playersNeeded > 0 ? (
        <div className="flex flex-col gap-2">
          {courtIds.length === 0 ? (
            <div
              role="alert"
              className="border-danger/40 text-danger flex items-center gap-2 rounded-xl border bg-red-50 px-3 py-2.5 text-xs font-semibold dark:border-red-500/50 dark:bg-red-950/40 dark:text-red-200"
            >
              <AlertTriangle className="h-4 w-4 shrink-0" aria-hidden="true" />
              <span>{t.noCourtsWarning}</span>
            </div>
          ) : null}

          {playersNeeded > 0 ? (
            <div
              role="alert"
              className="border-danger/40 text-danger flex items-center gap-2 rounded-xl border bg-red-50 px-3 py-2.5 text-xs font-semibold dark:border-red-500/50 dark:bg-red-950/40 dark:text-red-200"
            >
              <AlertTriangle className="h-4 w-4 shrink-0" aria-hidden="true" />
              <span>{t.formatInsufficientPlayers(playersNeeded)}</span>
            </div>
          ) : null}
        </div>
      ) : null}
    </section>
  );
}
