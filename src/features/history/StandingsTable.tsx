import { useMemo } from 'react';
import { Trophy } from 'lucide-react';
import type { Player, PlayerStats } from '@/domain';
import { cn } from '@/shared/lib/cn';
import type { Translations } from '@/state';

export interface StandingsTableProps {
  readonly players: readonly Player[];
  readonly playerStats: readonly PlayerStats[];
  readonly roundsCount: number;
  readonly t: Translations;
}

interface StandingEntry {
  readonly player: Player;
  readonly stats: PlayerStats;
}

const EMPTY_STATS: Omit<PlayerStats, 'playerId'> = {
  gamesScheduled: 0,
  completedMatches: 0,
  restCount: 0,
  maxConsecutiveRests: 0,
  wins: 0,
  losses: 0,
  draws: 0,
  pointsFor: 0,
  pointsAgainst: 0,
  pointDiff: 0,
  winRate: 0,
};

function compareStandings(a: StandingEntry, b: StandingEntry): number {
  if (b.stats.wins !== a.stats.wins) {
    return b.stats.wins - a.stats.wins;
  }

  if (b.stats.pointDiff !== a.stats.pointDiff) {
    return b.stats.pointDiff - a.stats.pointDiff;
  }

  if (b.stats.winRate !== a.stats.winRate) {
    return b.stats.winRate - a.stats.winRate;
  }

  if (b.stats.completedMatches !== a.stats.completedMatches) {
    return b.stats.completedMatches - a.stats.completedMatches;
  }

  return a.player.number - b.player.number;
}

function getRankBadgeClass(rank: number): string {
  if (rank === 1) {
    return 'bg-primary text-secondary dark:bg-secondary dark:text-dark-bg font-bold';
  }

  if (rank === 2) {
    return 'bg-amber-100 text-amber-900 dark:bg-amber-900/50 dark:text-amber-200 font-bold';
  }

  if (rank === 3) {
    return 'bg-slate-200 text-slate-800 dark:bg-slate-700 dark:text-slate-100 font-bold';
  }

  return 'text-ink-secondary dark:text-dark-ink-muted font-semibold';
}

function formatPointDiff(pointDiff: number): string {
  if (pointDiff > 0) {
    return `+${pointDiff}`;
  }

  return String(pointDiff);
}

function getPointDiffClass(pointDiff: number): string {
  if (pointDiff > 0) {
    return 'text-emerald-700 dark:text-emerald-400 font-semibold';
  }

  if (pointDiff < 0) {
    return 'text-danger dark:text-rose-400 font-semibold';
  }

  return 'text-ink-secondary dark:text-dark-ink-muted';
}

export function StandingsTable({
  players,
  playerStats,
  roundsCount,
  t,
}: StandingsTableProps) {
  const sortedStandings = useMemo(() => {
    const statsByPlayerId = new Map(playerStats.map((s) => [s.playerId, s]));

    const entries: StandingEntry[] = players.map((player) => ({
      player,
      stats: statsByPlayerId.get(player.id) ?? {
        playerId: player.id,
        ...EMPTY_STATS,
      },
    }));

    entries.sort(compareStandings);

    return entries;
  }, [players, playerStats]);

  const totalRoundsText = t.history.formatTotalRoundsBadge(roundsCount);

  return (
    <section
      aria-labelledby="standings-heading"
      className="border-border-subtle bg-surface-card dark:border-dark-border dark:bg-dark-card flex flex-col overflow-hidden rounded-lg border"
    >
      <header className="border-border-subtle dark:border-dark-border flex items-center justify-between gap-2 border-b px-4 py-3">
        <div className="flex items-center gap-2">
          <Trophy
            className="text-ink-primary dark:text-secondary h-5 w-5 shrink-0"
            aria-hidden="true"
          />
          <h2
            id="standings-heading"
            className="text-headline-md text-ink-primary dark:text-dark-ink font-bold"
          >
            {t.history.leaderboardTitle}
          </h2>
        </div>
        <span className="text-body-sm text-ink-secondary dark:text-dark-ink-muted font-mono tabular-nums">
          {totalRoundsText}
        </span>
      </header>

      <div className="overflow-x-auto">
        <table className="w-full border-collapse text-left">
          <thead>
            <tr className="border-border-subtle bg-surface-subtle dark:border-dark-border dark:bg-dark-surface-elevated border-b">
              <th
                scope="col"
                className="text-label-sm text-ink-secondary dark:text-dark-ink-muted py-2.5 pr-1.5 pl-3 font-semibold whitespace-nowrap sm:pl-4"
              >
                {t.history.colRank}
              </th>
              <th
                scope="col"
                className="text-label-sm text-ink-secondary dark:text-dark-ink-muted px-2 py-2.5 font-semibold whitespace-nowrap"
              >
                {t.history.colPlayer}
              </th>
              <th
                scope="col"
                className="text-label-sm text-ink-secondary dark:text-dark-ink-muted px-2 py-2.5 text-right font-semibold whitespace-nowrap"
              >
                {t.history.colGames}
              </th>
              <th
                scope="col"
                className="text-label-sm text-ink-secondary dark:text-dark-ink-muted px-2 py-2.5 text-right font-semibold whitespace-nowrap"
              >
                {t.history.colWinLoss}
              </th>
              <th
                scope="col"
                className="text-label-sm text-ink-secondary dark:text-dark-ink-muted px-2 py-2.5 text-right font-semibold whitespace-nowrap"
              >
                {t.history.colWinRate}
              </th>
              <th
                scope="col"
                className="text-label-sm text-ink-secondary dark:text-dark-ink-muted py-2.5 pr-3 pl-2 text-right font-semibold whitespace-nowrap sm:pr-4"
              >
                {t.history.colPointDiff}
              </th>
            </tr>
          </thead>
          <tbody className="divide-border-subtle dark:divide-dark-border divide-y">
            {sortedStandings.map(({ player, stats }, index) => {
              const rank = index + 1;
              const winRateDisplay =
                stats.completedMatches > 0
                  ? `${Math.round(stats.winRate * 100)}%`
                  : '—';

              return (
                <tr
                  key={player.id}
                  data-testid={`standings-row-${player.id}`}
                  className={cn(
                    'transition-colors duration-150',
                    rank === 1 && 'bg-surface-subtle/50 dark:bg-dark-bg/40',
                  )}
                >
                  <td className="py-2.5 pr-1.5 pl-3 whitespace-nowrap sm:pl-4">
                    <span
                      className={cn(
                        'text-mono-badge inline-flex min-w-[2rem] items-center justify-center rounded-sm px-1.5 py-1 font-mono tabular-nums',
                        getRankBadgeClass(rank),
                      )}
                    >
                      #{rank}
                    </span>
                  </td>
                  <td className="text-body-md text-ink-primary dark:text-dark-ink max-w-[140px] px-2 py-2.5 font-medium sm:max-w-none">
                    <div className="flex items-center gap-1.5">
                      <span className="truncate">{player.name}</span>
                      {!player.active && (
                        <span className="bg-resting-bg text-resting-ink shrink-0 rounded-full px-1.5 py-0.5 text-[10px] font-semibold dark:bg-amber-900/50 dark:text-amber-200">
                          {t.players.statusBreak}
                        </span>
                      )}
                    </div>
                  </td>
                  <td className="text-mono-badge text-ink-secondary dark:text-dark-ink-muted px-2 py-2.5 text-right font-mono whitespace-nowrap tabular-nums">
                    {stats.completedMatches}
                  </td>
                  <td className="text-mono-badge text-ink-primary dark:text-dark-ink px-2 py-2.5 text-right font-mono font-semibold whitespace-nowrap tabular-nums">
                    {stats.wins}-{stats.losses}
                  </td>
                  <td className="text-mono-badge text-ink-secondary dark:text-dark-ink-muted px-2 py-2.5 text-right font-mono whitespace-nowrap tabular-nums">
                    {winRateDisplay}
                  </td>
                  <td
                    className={cn(
                      'text-mono-badge py-2.5 pr-3 pl-2 text-right font-mono whitespace-nowrap tabular-nums sm:pr-4',
                      getPointDiffClass(stats.pointDiff),
                    )}
                  >
                    {formatPointDiff(stats.pointDiff)}
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
    </section>
  );
}
