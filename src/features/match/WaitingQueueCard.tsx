import { Coffee, Users } from 'lucide-react';
import type { Player } from '@/domain';
import { cn } from '@/shared/lib/cn';
import type { Translations } from '@/state';

interface WaitingQueueCardProps {
  readonly restingPlayerIds: readonly string[];
  readonly players: readonly Player[];
  readonly playerById: ReadonlyMap<string, Player>;
  readonly consecutiveRestByPlayerId: ReadonlyMap<string, number>;
  readonly gamesCountByPlayerId: ReadonlyMap<string, number>;
  readonly allowedConsecutiveRests?: number;
  readonly highlightedPlayerId: string | null;
  readonly onToggleHighlight: (playerId: string) => void;
  readonly t: Translations['match'];
}

export function WaitingQueueCard({
  restingPlayerIds,
  players,
  playerById,
  consecutiveRestByPlayerId,
  gamesCountByPlayerId,
  allowedConsecutiveRests,
  highlightedPlayerId,
  onToggleHighlight,
  t,
}: WaitingQueueCardProps) {
  const restingIdSet = new Set(restingPlayerIds);

  const restingPlayers: Player[] = restingPlayerIds.map(
    (id) =>
      playerById.get(id) ?? {
        id,
        number: 0,
        name: id,
        active: false,
      },
  );

  const pausedPlayers = players.filter(
    (player) => !player.active && !restingIdSet.has(player.id),
  );

  return (
    <section
      aria-labelledby="waiting-queue-heading"
      className="bg-resting-bg text-resting-ink dark:border-dark-border dark:bg-dark-card flex flex-col gap-3 rounded-lg border border-amber-300 p-4 dark:text-amber-200"
    >
      <header className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <Users className="h-4 w-4 shrink-0" aria-hidden="true" />
          <h2
            id="waiting-queue-heading"
            className="text-label-lg text-resting-ink font-bold dark:text-amber-200"
          >
            {t.waitingQueueTitle}
          </h2>
        </div>

        <span className="bg-surface-card text-resting-ink text-mono-badge dark:bg-dark-surface-elevated inline-flex items-center rounded-full px-2.5 py-0.5 font-mono font-bold tabular-nums dark:text-amber-200">
          {t.formatWaitingCount(restingPlayers.length)}
        </span>
      </header>

      {restingPlayers.length > 0 ? (
        <div className="flex flex-wrap gap-2">
          {restingPlayers.map((player) => {
            const isHighlighted = highlightedPlayerId === player.id;
            const streak = consecutiveRestByPlayerId.get(player.id) ?? 1;
            const gamesCount = gamesCountByPlayerId.get(player.id) ?? 0;
            const labelParts = [
              player.name,
              player.tier !== undefined ? `(${player.tier})` : null,
              t.formatConsecutiveRests(streak),
              t.formatGamesPlayed(gamesCount),
              !player.active ? t.pausedBadge : null,
            ].filter((part): part is string => part !== null);

            return (
              <button
                key={player.id}
                type="button"
                onClick={() => onToggleHighlight(player.id)}
                aria-pressed={isHighlighted}
                aria-label={labelParts.join(' ')}
                data-highlighted={isHighlighted ? 'true' : 'false'}
                className={cn(
                  'inline-flex min-h-[44px] flex-wrap items-center gap-2 rounded-full border px-3.5 py-2 text-left transition-all duration-150 motion-reduce:transition-none',
                  isHighlighted
                    ? 'border-secondary bg-primary text-secondary ring-secondary dark:bg-dark-bg dark:text-secondary ring-3'
                    : 'bg-surface-card text-ink-primary dark:border-dark-border dark:bg-dark-surface-elevated dark:text-dark-ink dark:hover:bg-dark-border border-amber-200 hover:bg-amber-50',
                )}
              >
                <span className="text-label-md font-semibold">
                  {player.name}
                </span>

                {player.tier !== undefined ? (
                  <span
                    className={cn(
                      'rounded-full px-1.5 py-0.5 font-mono text-[10px] font-bold',
                      isHighlighted
                        ? 'bg-dark-surface-elevated text-dark-ink'
                        : 'bg-surface-subtle text-ink-primary dark:bg-dark-card dark:text-dark-ink',
                    )}
                  >
                    {player.tier}
                  </span>
                ) : null}

                <span
                  className={cn(
                    'rounded-full px-2 py-0.5 font-mono text-[11px] font-bold tabular-nums',
                    streak > Math.max(1, allowedConsecutiveRests ?? 1)
                      ? 'bg-danger text-white'
                      : isHighlighted
                        ? 'bg-dark-surface-elevated text-amber-200'
                        : 'text-resting-ink bg-amber-100 dark:bg-amber-900/60 dark:text-amber-200',
                  )}
                >
                  {t.formatConsecutiveRests(streak)}
                </span>

                <span
                  className={cn(
                    'font-mono text-[11px] font-bold tabular-nums',
                    isHighlighted
                      ? 'text-dark-ink'
                      : 'text-ink-secondary dark:text-dark-ink-muted',
                  )}
                >
                  {t.formatGamesPlayed(gamesCount)}
                </span>

                {!player.active ? (
                  <span className="bg-ink-secondary rounded-full px-2 py-0.5 text-[11px] font-semibold text-white">
                    {t.pausedBadge}
                  </span>
                ) : null}
              </button>
            );
          })}
        </div>
      ) : (
        <p className="text-label-md text-resting-ink font-medium dark:text-amber-200/90">
          {t.noWaitingPlayers}
        </p>
      )}

      {pausedPlayers.length > 0 ? (
        <div className="dark:border-dark-border flex flex-wrap items-center gap-2 border-t border-amber-300/80 pt-2.5">
          <span className="text-body-sm text-resting-ink dark:text-dark-ink-muted inline-flex items-center gap-1 font-semibold">
            <Coffee className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
            <span>{t.pausedBadge}:</span>
          </span>

          {pausedPlayers.map((player) => {
            const isHighlighted = highlightedPlayerId === player.id;
            const gamesCount = gamesCountByPlayerId.get(player.id) ?? 0;

            return (
              <button
                key={player.id}
                type="button"
                onClick={() => onToggleHighlight(player.id)}
                aria-pressed={isHighlighted}
                aria-label={`${player.name} ${t.pausedBadge} ${t.formatGamesPlayed(gamesCount)}`}
                data-highlighted={isHighlighted ? 'true' : 'false'}
                className={cn(
                  'inline-flex min-h-[44px] items-center gap-2 rounded-full border px-3 py-1.5 text-left transition-all duration-150 motion-reduce:transition-none',
                  isHighlighted
                    ? 'border-secondary bg-primary text-secondary ring-secondary dark:bg-dark-bg ring-3'
                    : 'border-border-subtle bg-surface-card/90 text-ink-secondary hover:bg-surface-card dark:border-dark-border dark:bg-dark-surface-elevated dark:text-dark-ink-muted dark:hover:bg-dark-border',
                )}
              >
                <span className="text-label-md font-medium">{player.name}</span>
                <span
                  className={cn(
                    'rounded-full px-2 py-0.5 text-[10px] font-semibold',
                    isHighlighted
                      ? 'bg-dark-surface-elevated text-dark-ink'
                      : 'bg-surface-subtle text-ink-secondary dark:bg-dark-card dark:text-dark-ink-muted',
                  )}
                >
                  {t.pausedBadge}
                </span>
                <span className="font-mono text-[11px] font-bold tabular-nums">
                  {t.formatGamesPlayed(gamesCount)}
                </span>
              </button>
            );
          })}
        </div>
      ) : null}
    </section>
  );
}
