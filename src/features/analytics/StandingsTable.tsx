import { Trophy } from 'lucide-react';
import type { Player, PlayerStats } from '@/domain';
import { cn } from '@/shared/lib/cn';

export interface StandingsTableProps {
  readonly players: readonly Player[];
  readonly playerStats: readonly PlayerStats[];
  readonly roundsCount: number;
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
    return 'bg-primary text-surface-card font-bold';
  }

  if (rank === 2) {
    return 'bg-primary-subtle text-primary font-bold';
  }

  if (rank === 3) {
    return 'bg-surface-subtle text-ink-primary font-bold';
  }

  return 'text-ink-secondary font-semibold';
}

function formatPointDiff(pointDiff: number): string {
  if (pointDiff > 0) {
    return `+${pointDiff}`;
  }

  return String(pointDiff);
}

function formatRecord(stats: PlayerStats, showDraws: boolean): string {
  if (showDraws) {
    return `${stats.wins}-${stats.losses}-${stats.draws}`;
  }

  return `${stats.wins}-${stats.losses}`;
}

function getPointDiffClass(pointDiff: number): string {
  if (pointDiff > 0) {
    return 'text-primary font-semibold';
  }

  if (pointDiff < 0) {
    return 'text-danger font-semibold';
  }

  return 'text-ink-secondary';
}

function buildSortedStandings(
  players: readonly Player[],
  playerStats: readonly PlayerStats[],
): StandingEntry[] {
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
}

export function StandingsTable({
  players,
  playerStats,
  roundsCount,
}: StandingsTableProps) {
  const sortedStandings = buildSortedStandings(players, playerStats);

  const hasDraws = sortedStandings.some(({ stats }) => stats.draws > 0);

  return (
    <section
      aria-labelledby="standings-heading"
      className="border-border-subtle bg-surface-card flex flex-col overflow-hidden rounded-2xl border"
    >
      <header className="border-border-subtle flex items-center justify-between gap-2 border-b px-3.5 py-2.5">
        <div className="flex items-center gap-2">
          <Trophy
            className="text-primary h-4 w-4 shrink-0"
            aria-hidden="true"
          />
          <h2
            id="standings-heading"
            className="text-headline-md text-ink-primary font-bold"
          >
            順位表
          </h2>
        </div>
        <span className="bg-surface-subtle text-ink-secondary rounded-full px-2.5 py-0.5 font-mono text-xs font-semibold tabular-nums">
          全{roundsCount}試合
        </span>
      </header>

      <div className="overflow-x-auto">
        <table className="w-full border-collapse text-left">
          <thead>
            <tr className="border-border-subtle bg-surface-subtle border-b">
              <th
                scope="col"
                className="text-label-sm text-ink-secondary py-2 pr-1.5 pl-3 font-semibold whitespace-nowrap"
              >
                順位
              </th>
              <th
                scope="col"
                className="text-label-sm text-ink-secondary px-1.5 py-2 font-semibold whitespace-nowrap"
              >
                メンバー
              </th>
              <th
                scope="col"
                className="text-label-sm text-ink-secondary px-1.5 py-2 text-right font-semibold whitespace-nowrap"
              >
                試合
              </th>
              <th
                scope="col"
                title={hasDraws ? '勝-敗-引分' : undefined}
                className="text-label-sm text-ink-secondary px-1.5 py-2 text-right font-semibold whitespace-nowrap"
              >
                {hasDraws ? '勝敗分' : '勝敗'}
              </th>
              <th
                scope="col"
                className="text-label-sm text-ink-secondary px-1.5 py-2 text-right font-semibold whitespace-nowrap"
              >
                勝率
              </th>
              <th
                scope="col"
                className="text-label-sm text-ink-secondary py-2 pr-3 pl-1.5 text-right font-semibold whitespace-nowrap"
              >
                得失点
              </th>
            </tr>
          </thead>
          <tbody className="divide-border-subtle divide-y">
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
                    rank === 1 && 'bg-surface-subtle/40',
                  )}
                >
                  <td className="py-2 pr-1.5 pl-3 whitespace-nowrap">
                    <span
                      className={cn(
                        'text-mono-badge inline-flex min-w-[2rem] items-center justify-center rounded-md px-1.5 py-0.5 font-mono tabular-nums',
                        getRankBadgeClass(rank),
                      )}
                    >
                      #{rank}
                    </span>
                  </td>
                  <td className="text-body-md text-ink-primary max-w-[120px] truncate px-1.5 py-2 font-medium sm:max-w-[180px]">
                    <div className="flex min-w-0 items-center gap-1.5">
                      <span className="min-w-0 truncate">{player.name}</span>
                      {!player.active ? (
                        <span className="bg-resting-bg text-resting-ink shrink-0 rounded-full px-1.5 py-0.5 text-[10px] font-semibold">
                          休憩中
                        </span>
                      ) : null}
                    </div>
                  </td>
                  <td className="text-mono-badge text-ink-secondary px-1.5 py-2 text-right font-mono whitespace-nowrap tabular-nums">
                    {stats.completedMatches}
                  </td>
                  <td className="text-mono-badge text-ink-primary px-1.5 py-2 text-right font-mono font-semibold whitespace-nowrap tabular-nums">
                    {formatRecord(stats, hasDraws)}
                  </td>
                  <td className="text-mono-badge text-ink-secondary px-1.5 py-2 text-right font-mono whitespace-nowrap tabular-nums">
                    {winRateDisplay}
                  </td>
                  <td
                    className={cn(
                      'text-mono-badge py-2 pr-3 pl-1.5 text-right font-mono whitespace-nowrap tabular-nums',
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
