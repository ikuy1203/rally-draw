import { useState } from 'react';
import { useNavigate } from 'react-router';
import { Play } from 'lucide-react';
import {
  ALL_COURT_IDS,
  type CourtId,
  getEffectiveCourts,
  getMaxPlayableCourts,
  type MatchMode,
  MAX_PLAYERS,
  MIN_PLAYERS_BY_MODE,
  sortCourtIds,
} from '@/domain';
import {
  getLockedRoundsCount,
  getTranslations,
  MAX_TARGET_ROUNDS,
  useSessionStore,
} from '@/state';
import { CourtSelectorGrid } from './CourtSelectorGrid';
import { PlayerCountSection } from './PlayerCountSection';
import { SessionOptionsSection } from './SessionOptionsSection';

const MIN_TARGET_ROUNDS = 3;

export function SetupPage() {
  const navigate = useNavigate();
  const locale = useSessionStore((state) => state.locale);
  const players = useSessionStore((state) => state.players);
  const config = useSessionStore((state) => state.config);
  const rounds = useSessionStore((state) => state.rounds);
  const playedRoundIndices = useSessionStore(
    (state) => state.playedRoundIndices,
  );
  const updateSetup = useSessionStore((state) => state.updateSetup);
  const resetSession = useSessionStore((state) => state.resetSession);
  const [pendingModeChange, setPendingModeChange] = useState<MatchMode | null>(
    null,
  );

  const t = getTranslations(locale);

  const activeCount = players.filter((player) => player.active).length;
  const minPlayers = MIN_PLAYERS_BY_MODE.singles;
  const minRequiredPlayers = MIN_PLAYERS_BY_MODE[config.mode];
  const effectiveCourts = getEffectiveCourts(
    config.courtIds,
    activeCount,
    config.mode,
  );
  const canStart =
    effectiveCourts.length > 0 && activeCount >= minRequiredPlayers;
  const minTargetRounds = Math.max(
    MIN_TARGET_ROUNDS,
    getLockedRoundsCount(rounds, playedRoundIndices),
  );
  const hasRecordedScores = rounds.some((round) =>
    round.matches.some((match) => match.score !== undefined),
  );
  const activePendingModeChange =
    pendingModeChange !== null &&
    pendingModeChange !== config.mode &&
    hasRecordedScores
      ? pendingModeChange
      : null;

  const handleSelectMode = (targetMode: MatchMode) => {
    if (targetMode === config.mode) {
      setPendingModeChange(null);

      return;
    }

    if (!hasRecordedScores) {
      setPendingModeChange(null);
      updateSetup({ mode: targetMode });

      return;
    }

    setPendingModeChange(targetMode);
  };

  const handleToggleCourt = (courtId: CourtId) => {
    const exists = config.courtIds.includes(courtId);
    const nextCourts = exists
      ? config.courtIds.filter((id) => id !== courtId)
      : sortCourtIds([...config.courtIds, courtId]);

    updateSetup({ courtIds: nextCourts });
  };

  const handleSelectRecommendedCourts = () => {
    const recommendedCount = Math.max(
      1,
      getMaxPlayableCourts(activeCount, config.mode),
    );

    updateSetup({ courtIds: ALL_COURT_IDS.slice(0, recommendedCount) });
  };

  return (
    <div className="flex flex-col gap-4 pb-2">
      <div className="flex items-center justify-between gap-2">
        <h1 className="text-ink-primary dark:text-dark-ink text-2xl font-bold tracking-tight">
          {t.setup.title}
        </h1>
        <span className="border-border-subtle bg-surface-card text-ink-primary dark:border-dark-border dark:bg-dark-card dark:text-dark-ink rounded-full border px-3 py-1 font-mono text-xs font-bold tabular-nums">
          {t.header.formatActiveSummary(activeCount, effectiveCourts.length)}
        </span>
      </div>

      <section
        aria-labelledby="setup-format-heading"
        className="flex flex-col gap-2"
      >
        <div className="flex items-center justify-between gap-2">
          <h2
            id="setup-format-heading"
            className="text-ink-secondary dark:text-dark-ink-muted text-sm font-semibold"
          >
            {t.setup.formatTitle}
          </h2>
          <span className="text-ink-secondary dark:text-dark-ink-muted text-xs font-medium tabular-nums">
            {config.mode === 'doubles'
              ? t.setup.formatHintDoubles
              : t.setup.formatHintSingles}
          </span>
        </div>

        <div
          role="group"
          aria-labelledby="setup-format-heading"
          className="border-border-subtle bg-surface-subtle dark:border-dark-border dark:bg-dark-card grid grid-cols-2 gap-1.5 rounded-xl border p-1"
        >
          <button
            type="button"
            aria-pressed={config.mode === 'doubles'}
            onClick={() => handleSelectMode('doubles')}
            className={
              config.mode === 'doubles'
                ? 'bg-primary text-secondary dark:bg-secondary dark:text-primary min-h-[44px] rounded-lg px-4 py-2 text-sm font-bold transition-colors motion-reduce:transition-none'
                : 'text-ink-secondary hover:text-ink-primary dark:text-dark-ink-muted dark:hover:text-dark-ink min-h-[44px] rounded-lg px-4 py-2 text-sm font-semibold transition-colors motion-reduce:transition-none'
            }
          >
            {t.setup.doubles}
          </button>

          <button
            type="button"
            aria-pressed={config.mode === 'singles'}
            onClick={() => handleSelectMode('singles')}
            className={
              config.mode === 'singles'
                ? 'bg-primary text-secondary dark:bg-secondary dark:text-primary min-h-[44px] rounded-lg px-4 py-2 text-sm font-bold transition-colors motion-reduce:transition-none'
                : 'text-ink-secondary hover:text-ink-primary dark:text-dark-ink-muted dark:hover:text-dark-ink min-h-[44px] rounded-lg px-4 py-2 text-sm font-semibold transition-colors motion-reduce:transition-none'
            }
          >
            {t.setup.singles}
          </button>
        </div>

        {activePendingModeChange !== null ? (
          <div
            role="region"
            aria-label={t.setup.confirmModeChangeCta}
            className="border-danger/40 flex flex-col gap-3 rounded-xl border bg-red-50 p-3 dark:border-red-500/50 dark:bg-red-950/40"
          >
            <p className="text-danger text-xs font-semibold dark:text-red-200">
              {t.setup.confirmModeChange}
            </p>
            <div className="grid grid-cols-2 gap-2">
              <button
                type="button"
                onClick={() => setPendingModeChange(null)}
                className="border-border-subtle bg-surface-card text-ink-primary hover:border-primary/40 dark:border-dark-border dark:bg-dark-card dark:text-dark-ink min-h-[44px] rounded-xl border px-3 py-2 text-xs font-bold transition-colors motion-reduce:transition-none"
              >
                {t.match.scoreCancel}
              </button>
              <button
                type="button"
                onClick={() => {
                  updateSetup({ mode: activePendingModeChange });
                  setPendingModeChange(null);
                }}
                className="bg-danger min-h-[44px] rounded-xl px-3 py-2 text-xs font-bold text-white transition-colors hover:bg-red-800 motion-reduce:transition-none dark:bg-red-700 dark:hover:bg-red-600"
              >
                {t.setup.confirmModeChangeCta}
              </button>
            </div>
          </div>
        ) : null}
      </section>

      <PlayerCountSection
        playerCount={players.length}
        activeCount={activeCount}
        minPlayers={minPlayers}
        maxPlayers={MAX_PLAYERS}
        t={t.setup}
        activeSummaryText={t.players.formatSummary(activeCount, players.length)}
        onChangeCount={(playerCount) => updateSetup({ playerCount })}
      />

      <CourtSelectorGrid
        courtIds={config.courtIds}
        effectiveCourts={effectiveCourts}
        activeCount={activeCount}
        minRequiredPlayers={minRequiredPlayers}
        t={t.setup}
        onToggleCourt={handleToggleCourt}
        onSelectAll={() => updateSetup({ courtIds: [...ALL_COURT_IDS] })}
        onSelectRecommended={handleSelectRecommendedCourts}
        onClear={() => updateSetup({ courtIds: [] })}
      />

      <SessionOptionsSection
        targetRounds={config.targetRounds}
        minTargetRounds={minTargetRounds}
        maxTargetRounds={MAX_TARGET_ROUNDS}
        timerSeconds={config.timerSeconds}
        balanceTiers={config.balanceTiers}
        t={t.setup}
        resetConfirmLabel={t.errorBoundary.resetCta}
        cancelLabel={t.match.scoreCancel}
        onChangeRounds={(targetRounds) => updateSetup({ targetRounds })}
        onChangeTimer={(timerSeconds) => updateSetup({ timerSeconds })}
        onToggleBalanceTiers={(balanceTiers) => updateSetup({ balanceTiers })}
        onResetSession={() => {
          setPendingModeChange(null);
          resetSession();
        }}
      />

      {/* Sticky only at md+ to avoid overlapping courts on short viewports */}
      <div className="border-border-subtle bg-surface-card/95 dark:border-dark-border dark:bg-dark-card/95 z-20 rounded-2xl border p-3 shadow-sm backdrop-blur-sm md:sticky md:bottom-[calc(4.75rem+env(safe-area-inset-bottom))]">
        <button
          type="button"
          disabled={!canStart}
          onClick={() => void navigate('/match')}
          className="bg-primary text-secondary hover:bg-primary/90 dark:bg-secondary dark:text-primary dark:hover:bg-secondary/90 inline-flex min-h-[48px] w-full items-center justify-center gap-2 rounded-xl px-6 py-3 text-base font-bold transition-transform active:scale-[0.98] disabled:cursor-not-allowed disabled:opacity-45 motion-reduce:transition-none motion-reduce:active:scale-100"
        >
          <Play className="h-5 w-5 fill-current" aria-hidden="true" />
          <span>{t.setup.startCta}</span>
        </button>
      </div>
    </div>
  );
}
