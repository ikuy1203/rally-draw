import { useMemo } from 'react';
import { Scale } from 'lucide-react';
import type { FairnessMetrics, MatchMode, Player, PlayerStats } from '@/domain';
import { cn } from '@/shared/lib/cn';
import type { Translations } from '@/state';

export interface FairnessSummaryCardProps {
  readonly fairness: FairnessMetrics;
  readonly players: readonly Player[];
  readonly playerStats: readonly PlayerStats[];
  readonly roundsCount: number;
  readonly mode: MatchMode;
  readonly t: Translations;
}

export function FairnessSummaryCard({
  fairness,
  players,
  playerStats,
  roundsCount,
  mode,
  t,
}: FairnessSummaryCardProps) {
  const isHealthy =
    !fairness.hasIntraRoundDuplicate &&
    fairness.gamesSpread <= 1 &&
    fairness.backToBackPartnerRepeats === 0 &&
    fairness.maxConsecutiveSitOuts <= fairness.allowedConsecutiveSitOuts;

  const coveredPairs = Math.max(
    0,
    fairness.totalPossiblePartnerPairs - fairness.uncoveredPartnerPairs,
  );
  const coveragePct = Math.round(fairness.partnerCoverageRate * 100);
  const hasPartnerPairs =
    roundsCount > 0 &&
    mode === 'doubles' &&
    fairness.totalPossiblePartnerPairs > 0;
  const hasBackToBackMetric = roundsCount > 0 && mode === 'doubles';

  const coveredOpponentPairs = Math.max(
    0,
    fairness.totalPossibleOpponentPairs - fairness.uncoveredOpponentPairs,
  );
  const opponentCoveragePct = Math.round(fairness.opponentCoverageRate * 100);
  const hasOpponentPairs =
    roundsCount > 0 && fairness.totalPossibleOpponentPairs > 0;

  const hasGamesOffset = players.some(
    (player) => player.active && (player.gamesOffset ?? 0) > 0,
  );
  const spreadDiffLabel = hasGamesOffset
    ? t.history.formatGamesSpreadAdjusted(fairness.gamesSpread)
    : t.history.formatGamesSpreadDiff(fairness.gamesSpread);

  const playerBars = useMemo(() => {
    const statsById = new Map(playerStats.map((s) => [s.playerId, s]));
    const orderedPlayers = [...players].sort((a, b) => a.number - b.number);

    let scaleMax = Math.max(1, roundsCount);

    for (const stat of playerStats) {
      scaleMax = Math.max(scaleMax, stat.gamesScheduled + stat.restCount);
    }

    return {
      scaleMax,
      rows: orderedPlayers.map((player) => {
        const stat = statsById.get(player.id);
        const gamesScheduled = stat?.gamesScheduled ?? 0;
        const restCount = stat?.restCount ?? 0;

        return {
          player,
          gamesScheduled,
          restCount,
        };
      }),
    };
  }, [players, playerStats, roundsCount]);

  return (
    <section
      aria-labelledby="fairness-heading"
      className="border-border-subtle bg-surface-card dark:border-dark-border dark:bg-dark-card flex flex-col gap-4 rounded-lg border p-4"
    >
      <header className="flex flex-wrap items-start justify-between gap-2">
        <div className="flex min-w-0 items-start gap-2">
          <Scale
            className="text-ink-primary dark:text-secondary mt-0.5 h-5 w-5 shrink-0"
            aria-hidden="true"
          />
          <div className="flex min-w-0 flex-col gap-0.5">
            <h2
              id="fairness-heading"
              className="text-headline-md text-ink-primary dark:text-dark-ink font-bold"
            >
              {t.history.fairnessTitle}
            </h2>
            <p className="text-body-sm text-ink-secondary dark:text-dark-ink-muted">
              {t.history.formatFairnessScope(roundsCount)}
            </p>
          </div>
        </div>

        <span
          data-testid="fairness-health-pill"
          className={cn(
            'text-label-sm shrink-0 rounded-full px-2.5 py-1 font-semibold',
            isHealthy
              ? 'bg-success text-white dark:bg-emerald-800 dark:text-emerald-50'
              : fairness.hasIntraRoundDuplicate
                ? 'bg-danger text-white dark:bg-rose-800 dark:text-rose-50'
                : 'bg-resting-bg text-resting-ink border border-amber-300 dark:border-amber-700 dark:bg-amber-900/50 dark:text-amber-200',
          )}
        >
          {isHealthy
            ? t.history.fairnessHealthy
            : t.history.fairnessNeedsAttention}
        </span>
      </header>

      <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-3">
        <div className="bg-surface-subtle dark:bg-dark-surface-elevated flex flex-col items-center justify-center gap-1 rounded-md p-3 text-center">
          <span className="text-label-sm text-ink-secondary dark:text-dark-ink-muted font-semibold">
            {t.history.metricGamesSpread}
          </span>
          <span
            className={cn(
              'text-mono-timer font-mono font-bold tabular-nums',
              fairness.gamesSpread > 1
                ? 'text-danger dark:text-rose-400'
                : 'text-ink-primary dark:text-dark-ink',
            )}
          >
            {fairness.minGames}–{fairness.maxGames}
          </span>
          <span className="text-mono-badge text-ink-secondary dark:text-dark-ink-muted font-mono font-semibold tabular-nums">
            {spreadDiffLabel}
          </span>
        </div>

        <div className="bg-surface-subtle dark:bg-dark-surface-elevated flex flex-col items-center justify-center gap-1 rounded-md p-3 text-center">
          <span className="text-label-sm text-ink-secondary dark:text-dark-ink-muted font-semibold">
            {t.history.metricMaxConsecutiveRest}
          </span>
          <span
            className={cn(
              'text-mono-timer font-mono font-bold tabular-nums',
              fairness.maxConsecutiveSitOuts >
                fairness.allowedConsecutiveSitOuts
                ? 'text-danger dark:text-rose-400'
                : 'text-ink-primary dark:text-dark-ink',
            )}
          >
            {fairness.maxConsecutiveSitOuts}
          </span>
          {roundsCount > 0 && (
            <span className="text-mono-badge text-ink-secondary dark:text-dark-ink-muted font-mono font-semibold tabular-nums">
              {t.history.formatAllowedConsecutiveRest(
                fairness.allowedConsecutiveSitOuts,
              )}
            </span>
          )}
        </div>

        <div className="bg-surface-subtle dark:bg-dark-surface-elevated flex flex-col items-center justify-center gap-1 rounded-md p-3 text-center">
          <span className="text-label-sm text-ink-secondary dark:text-dark-ink-muted font-semibold">
            {t.history.metricPairCoverage}
          </span>
          <span
            className={cn(
              'text-mono-timer font-mono font-bold tabular-nums',
              hasPartnerPairs
                ? 'text-emerald-800 dark:text-emerald-400'
                : 'text-ink-secondary dark:text-dark-ink-muted',
            )}
          >
            {hasPartnerPairs ? `${coveragePct}%` : '—'}
          </span>
          {hasPartnerPairs && (
            <span className="text-mono-badge text-ink-secondary dark:text-dark-ink-muted font-mono font-semibold tabular-nums">
              {coveredPairs}/{fairness.totalPossiblePartnerPairs}
            </span>
          )}
        </div>

        <div
          data-testid="fairness-opponent-variety"
          className="bg-surface-subtle dark:bg-dark-surface-elevated flex flex-col items-center justify-center gap-1 rounded-md p-3 text-center"
        >
          <span className="text-label-sm text-ink-secondary dark:text-dark-ink-muted font-semibold">
            {t.history.metricOpponentSpread}
          </span>
          <span
            className={cn(
              'text-mono-timer font-mono font-bold tabular-nums',
              hasOpponentPairs
                ? 'text-emerald-800 dark:text-emerald-400'
                : 'text-ink-secondary dark:text-dark-ink-muted',
            )}
          >
            {hasOpponentPairs
              ? `${coveredOpponentPairs} / ${fairness.totalPossibleOpponentPairs}`
              : '—'}
          </span>
          {hasOpponentPairs && (
            <span className="text-mono-badge text-ink-secondary dark:text-dark-ink-muted font-mono font-semibold tabular-nums">
              {t.history.formatOpponentSubMetric(
                opponentCoveragePct,
                coveredOpponentPairs > 0 ? fairness.maxOpponentPairCount : 0,
              )}
            </span>
          )}
        </div>

        <div className="bg-surface-subtle dark:bg-dark-surface-elevated flex flex-col items-center justify-center gap-1 rounded-md p-3 text-center">
          <span className="text-label-sm text-ink-secondary dark:text-dark-ink-muted font-semibold">
            {t.history.metricBackToBackPartner}
          </span>
          <span
            className={cn(
              'text-mono-timer font-mono font-bold tabular-nums',
              !hasBackToBackMetric
                ? 'text-ink-secondary dark:text-dark-ink-muted'
                : fairness.backToBackPartnerRepeats === 0
                  ? 'text-ink-primary dark:text-dark-ink'
                  : 'text-danger dark:text-rose-400',
            )}
          >
            {hasBackToBackMetric ? fairness.backToBackPartnerRepeats : '—'}
          </span>
        </div>

        <div className="bg-surface-subtle dark:bg-dark-surface-elevated flex flex-col items-center justify-center gap-1 rounded-md p-3 text-center">
          <span className="text-label-sm text-ink-secondary dark:text-dark-ink-muted font-semibold">
            {t.history.metricDuplicateCheck}
          </span>
          <span
            className={cn(
              'text-label-lg font-bold',
              fairness.hasIntraRoundDuplicate
                ? 'text-danger dark:text-rose-400'
                : 'text-emerald-800 dark:text-emerald-400',
            )}
          >
            {fairness.hasIntraRoundDuplicate
              ? t.history.detected
              : t.history.none}
          </span>
        </div>
      </div>

      {playerBars.rows.length > 0 && (
        <div className="border-border-subtle dark:border-dark-border flex flex-col gap-2.5 border-t pt-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h3 className="text-label-md text-ink-primary dark:text-dark-ink font-semibold">
              {t.history.playerGamesRestsTitle}
            </h3>
            <div className="text-label-sm text-ink-secondary dark:text-dark-ink-muted flex items-center gap-3 font-medium">
              <span className="inline-flex items-center gap-1">
                <span
                  className="bg-court-surface inline-block h-2.5 w-2.5 rounded-full dark:bg-emerald-400"
                  aria-hidden="true"
                />
                {t.history.legendGames}
              </span>
              <span className="inline-flex items-center gap-1">
                <span
                  className="inline-block h-2.5 w-2.5 rounded-full bg-amber-500 dark:bg-amber-400"
                  aria-hidden="true"
                />
                {t.history.legendRests}
              </span>
            </div>
          </div>

          <ul className="flex flex-col gap-2">
            {playerBars.rows.map(({ player, gamesScheduled, restCount }) => {
              const gamesWidthPct = Math.min(
                100,
                Math.round((gamesScheduled / playerBars.scaleMax) * 100),
              );
              const restsWidthPct = Math.min(
                100 - gamesWidthPct,
                Math.round((restCount / playerBars.scaleMax) * 100),
              );

              return (
                <li
                  key={player.id}
                  data-testid={`fairness-player-bar-${player.id}`}
                  className="grid grid-cols-[minmax(0,1fr)_minmax(80px,1.2fr)_auto] items-center gap-2.5"
                >
                  <div className="flex min-w-0 items-center gap-1.5">
                    <span className="text-mono-badge bg-surface-subtle text-ink-secondary dark:bg-dark-surface-elevated dark:text-dark-ink-muted shrink-0 rounded-sm px-1.5 py-0.5 font-mono font-semibold tabular-nums">
                      #{player.number}
                    </span>
                    <span className="text-body-sm text-ink-primary dark:text-dark-ink truncate font-medium">
                      {player.name}
                    </span>
                    {!player.active && (
                      <span className="bg-resting-bg text-resting-ink shrink-0 rounded-full px-1.5 py-0.5 text-[10px] font-semibold dark:bg-amber-900/50 dark:text-amber-200">
                        {t.players.statusBreak}
                      </span>
                    )}
                  </div>

                  <div
                    role="img"
                    aria-label={`${player.name}: ${t.players.formatPlayerRecord(gamesScheduled, restCount)}`}
                    className="bg-surface-subtle dark:bg-dark-surface-elevated flex h-2.5 w-full overflow-hidden rounded-full"
                  >
                    <div
                      className="bg-court-surface h-full transition-all duration-150 dark:bg-emerald-400"
                      style={{ width: `${gamesWidthPct}%` }}
                    />
                    <div
                      className="h-full bg-amber-500 transition-all duration-150 dark:bg-amber-400"
                      style={{ width: `${restsWidthPct}%` }}
                    />
                  </div>

                  <span className="text-mono-badge text-ink-secondary dark:text-dark-ink-muted text-right font-mono font-semibold whitespace-nowrap tabular-nums">
                    {t.players.formatPlayerRecord(gamesScheduled, restCount)}
                  </span>
                </li>
              );
            })}
          </ul>
        </div>
      )}
    </section>
  );
}
