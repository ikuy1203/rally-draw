import { useMemo } from 'react';
import { AlertTriangle, CheckCircle2 } from 'lucide-react';
import type { FairnessMetrics, MatchMode, Player, PlayerStats } from '@/domain';
import { cn } from '@/shared/lib/cn';
import {
  formatPlayerAccessibleLabel,
  formatPlayerDisplayName,
  isDefaultPlayerLabel,
} from '@/state';

export interface FairnessSummaryCardProps {
  readonly fairness: FairnessMetrics;
  readonly players: readonly Player[];
  readonly playerStats: readonly PlayerStats[];
  readonly roundsCount: number;
  readonly mode: MatchMode;
}

export function FairnessSummaryCard({
  fairness,
  players,
  playerStats,
  roundsCount,
  mode,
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
  const gamesRangeLabel = hasGamesOffset
    ? `実出場 ${fairness.minGames}〜${fairness.maxGames}試合`
    : `${fairness.minGames}〜${fairness.maxGames}試合`;

  const playerBars = useMemo(() => {
    const statsById = new Map(playerStats.map((s) => [s.playerId, s]));
    const orderedPlayers = [...players].sort((a, b) => a.number - b.number);
    const hasDetailedLabels = orderedPlayers.some(
      (player) => !isDefaultPlayerLabel(player) || !player.active,
    );

    let scaleMax = Math.max(1, roundsCount);

    for (const stat of playerStats) {
      scaleMax = Math.max(scaleMax, stat.gamesScheduled + stat.restCount);
    }

    return {
      scaleMax,
      hasDetailedLabels,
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
    <section aria-labelledby="fairness-heading" className="flex flex-col gap-4">
      <div className="grid grid-cols-2 gap-2 min-[360px]:grid-cols-3">
        <div className="bg-surface-subtle flex flex-col gap-1 rounded-xl p-2.5">
          <span className="text-label-sm text-ink-secondary font-semibold">
            試合数差
          </span>
          <div className="flex items-baseline gap-1.5">
            <span
              className={cn(
                'text-headline-lg font-mono font-bold tabular-nums',
                fairness.gamesSpread > 1 ? 'text-danger' : 'text-ink-primary',
              )}
            >
              {fairness.gamesSpread}
            </span>
            {hasGamesOffset ? (
              <span className="text-label-sm text-ink-secondary font-semibold">
                補正済
              </span>
            ) : null}
          </div>
          <span className="text-label-sm text-ink-secondary font-mono tabular-nums">
            {gamesRangeLabel}
          </span>
        </div>

        <div className="bg-surface-subtle flex flex-col gap-1 rounded-xl p-2.5">
          <span className="text-label-sm text-ink-secondary font-semibold">
            最大連続休憩
          </span>
          <span
            className={cn(
              'text-headline-lg font-mono font-bold tabular-nums',
              fairness.maxConsecutiveSitOuts >
                fairness.allowedConsecutiveSitOuts
                ? 'text-danger'
                : 'text-ink-primary',
            )}
          >
            {fairness.maxConsecutiveSitOuts}回
          </span>
          <span className="text-label-sm text-ink-secondary font-mono tabular-nums">
            {roundsCount > 0
              ? `上限 ${fairness.allowedConsecutiveSitOuts}回`
              : '—'}
          </span>
        </div>

        <div className="bg-surface-subtle flex flex-col gap-1 rounded-xl p-2.5">
          <span className="text-label-sm text-ink-secondary font-semibold">
            ペア網羅率
          </span>
          <span
            className={cn(
              'text-headline-lg font-mono font-bold tabular-nums',
              hasPartnerPairs ? 'text-primary' : 'text-ink-secondary',
            )}
          >
            {hasPartnerPairs ? `${coveragePct}%` : '—'}
          </span>
          <span className="text-label-sm text-ink-secondary font-mono tabular-nums">
            {hasPartnerPairs
              ? `${coveredPairs}/${fairness.totalPossiblePartnerPairs}組`
              : '—'}
          </span>
        </div>

        <div
          data-testid="fairness-opponent-variety"
          className="bg-surface-subtle flex flex-col gap-1 rounded-xl p-2.5"
        >
          <span className="text-label-sm text-ink-secondary font-semibold">
            対戦相手の分散
          </span>
          <span
            className={cn(
              'text-mono-timer font-mono font-bold tabular-nums',
              hasOpponentPairs ? 'text-primary' : 'text-ink-secondary',
            )}
          >
            {hasOpponentPairs
              ? `${coveredOpponentPairs}/${fairness.totalPossibleOpponentPairs}`
              : '—'}
          </span>
          <span
            title={
              hasOpponentPairs
                ? '相手ペア網羅率・同一相手との最大対戦回数'
                : undefined
            }
            className="text-label-sm text-ink-secondary font-mono tabular-nums"
          >
            {hasOpponentPairs
              ? `${opponentCoveragePct}%・最大${coveredOpponentPairs > 0 ? fairness.maxOpponentPairCount : 0}回`
              : '—'}
          </span>
        </div>

        <div className="bg-surface-subtle flex flex-col gap-1 rounded-xl p-2.5">
          <span className="text-label-sm text-ink-secondary font-semibold">
            連続同一ペア
          </span>
          <span
            className={cn(
              'text-mono-timer font-mono font-bold tabular-nums',
              !hasBackToBackMetric
                ? 'text-ink-secondary'
                : fairness.backToBackPartnerRepeats === 0
                  ? 'text-ink-primary'
                  : 'text-danger',
            )}
          >
            {hasBackToBackMetric
              ? `${fairness.backToBackPartnerRepeats}回`
              : '—'}
          </span>
          <span className="text-label-sm text-ink-secondary">
            {hasBackToBackMetric
              ? fairness.backToBackPartnerRepeats === 0
                ? '連続なし'
                : '連続あり'
              : '—'}
          </span>
        </div>

        <div className="bg-surface-subtle flex flex-col gap-1 rounded-xl p-2.5">
          <span className="text-label-sm text-ink-secondary font-semibold">
            同試合内重複
          </span>
          <span
            className={cn(
              'text-label-lg font-bold',
              fairness.hasIntraRoundDuplicate ? 'text-danger' : 'text-primary',
            )}
          >
            {fairness.hasIntraRoundDuplicate ? 'あり' : 'なし'}
          </span>
          <span className="text-label-sm text-ink-secondary font-mono tabular-nums">
            全{roundsCount}試合
          </span>
        </div>
      </div>

      <div className="flex flex-col gap-2">
        <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
          <div className="flex items-center gap-2">
            <h2
              id="fairness-heading"
              className="text-headline-md text-ink-primary font-bold"
            >
              出場・休憩バランス
            </h2>
            <div className="text-label-sm text-ink-secondary hidden items-center gap-2 font-medium sm:flex">
              <span className="inline-flex items-center gap-1">
                <span
                  className="bg-primary inline-block h-2 w-2 rounded-full"
                  aria-hidden="true"
                />
                試合
              </span>
              <span className="inline-flex items-center gap-1">
                <span
                  className="inline-block h-2 w-2 rounded-full bg-amber-400"
                  aria-hidden="true"
                />
                休憩
              </span>
            </div>
          </div>

          <span
            data-testid="fairness-health-pill"
            className={cn(
              'text-label-sm inline-flex shrink-0 items-center gap-1 rounded-full px-2.5 py-1 font-semibold',
              isHealthy
                ? 'bg-primary-subtle text-primary'
                : fairness.hasIntraRoundDuplicate
                  ? 'bg-danger text-white'
                  : 'bg-resting-bg text-resting-ink',
            )}
          >
            {isHealthy ? (
              <CheckCircle2 className="h-3.5 w-3.5" aria-hidden="true" />
            ) : (
              <AlertTriangle className="h-3.5 w-3.5" aria-hidden="true" />
            )}
            <span>{isHealthy ? 'バランス良好' : '要確認'}</span>
          </span>
        </div>

        {playerBars.rows.length > 0 ? (
          <ul className="divide-border-subtle flex flex-col divide-y">
            {playerBars.rows.map(({ player, gamesScheduled, restCount }) => {
              const isNumberOnly = isDefaultPlayerLabel(player);
              const displayName = formatPlayerDisplayName(player);
              const accessiblePlayer = formatPlayerAccessibleLabel(player);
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
                  className="flex items-center justify-between gap-2.5 py-2.5"
                >
                  <div
                    className={cn(
                      'flex min-w-0 shrink-0 items-center gap-1.5',
                      playerBars.hasDetailedLabels ? 'w-28' : 'w-9',
                    )}
                  >
                    <span
                      className={cn(
                        'text-mono-badge shrink-0 font-mono font-bold tabular-nums',
                        isNumberOnly
                          ? 'text-ink-primary'
                          : 'text-ink-secondary',
                      )}
                    >
                      #{player.number}
                    </span>
                    {!isNumberOnly ? (
                      <span className="text-body-md text-ink-primary truncate font-medium">
                        {displayName}
                      </span>
                    ) : null}
                    {!player.active ? (
                      <span className="bg-resting-bg text-resting-ink shrink-0 rounded-full px-1.5 py-0.5 text-[10px] font-semibold">
                        休憩中
                      </span>
                    ) : null}
                  </div>

                  <div
                    role="img"
                    aria-label={`${accessiblePlayer}: ${gamesScheduled}試合 / ${restCount}休`}
                    className="bg-surface-subtle flex h-2.5 flex-1 gap-0.5 overflow-hidden rounded-full"
                  >
                    {gamesWidthPct > 0 ? (
                      <div
                        className="bg-primary h-full rounded-full transition-all duration-150"
                        style={{ width: `${gamesWidthPct}%` }}
                      />
                    ) : null}
                    {restsWidthPct > 0 ? (
                      <div
                        className="h-full rounded-full bg-amber-400 transition-all duration-150"
                        style={{ width: `${restsWidthPct}%` }}
                      />
                    ) : null}
                  </div>

                  <span className="text-label-sm text-ink-secondary w-20 shrink-0 text-right font-mono font-semibold whitespace-nowrap tabular-nums">
                    {gamesScheduled}試合 / {restCount}休
                  </span>
                </li>
              );
            })}
          </ul>
        ) : null}
      </div>
    </section>
  );
}
