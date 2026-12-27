import type { Player } from '@/domain';
import { cn } from '@/shared/lib/cn';
import {
  formatPlayerLabel,
  isDefaultPlayerLabel,
  resolvePlayerById,
} from '@/state';

export interface WaitingQueueCardProps {
  readonly restingPlayerIds: readonly string[];
  readonly players: readonly Player[];
  readonly playerById: ReadonlyMap<string, Player>;
  readonly consecutiveRestByPlayerId: ReadonlyMap<string, number>;
  readonly gamesCountByPlayerId: ReadonlyMap<string, number>;
  readonly allowedConsecutiveRests?: number;
  readonly balanceTiers: boolean;
  readonly highlightedPlayerId: string | null;
  readonly onToggleHighlight: (playerId: string) => void;
  readonly onOpenRoster: () => void;
}

export function WaitingQueueCard({
  restingPlayerIds,
  players,
  playerById,
  consecutiveRestByPlayerId,
  gamesCountByPlayerId,
  allowedConsecutiveRests,
  balanceTiers,
  highlightedPlayerId,
  onToggleHighlight,
  onOpenRoster,
}: WaitingQueueCardProps) {
  const restingIdSet = new Set(restingPlayerIds);

  const restingPlayers: Player[] = restingPlayerIds.map((id) =>
    resolvePlayerById(playerById, id),
  );

  const pausedPlayers = players.filter(
    (player) => !player.active && !restingIdSet.has(player.id),
  );

  const allowedLimit = Math.max(1, allowedConsecutiveRests ?? 1);
  const isCompactEmpty =
    restingPlayers.length === 0 && pausedPlayers.length === 0;

  return (
    <section
      aria-labelledby="waiting-queue-heading"
      className={cn(
        'border-border-subtle bg-surface-subtle/80 flex flex-col gap-2.5 rounded-2xl border px-3.5',
        isCompactEmpty ? 'py-2' : 'py-3',
      )}
    >
      <div className="flex items-center justify-between gap-2">
        <h2
          id="waiting-queue-heading"
          className="text-ink-primary text-sm font-bold whitespace-nowrap tabular-nums"
        >
          待機中・{restingPlayers.length}名
        </h2>

        <button
          type="button"
          onClick={onOpenRoster}
          className="text-primary hover:bg-primary-subtle/60 inline-flex min-h-[44px] min-w-[44px] items-center rounded-xl px-2.5 text-xs font-bold whitespace-nowrap transition-colors duration-150 sm:text-sm"
        >
          + 途中参加・休憩調整
        </button>
      </div>

      {restingPlayers.length > 0 ? (
        <div className="flex flex-wrap items-center gap-2">
          {restingPlayers.map((player) => {
            const isHighlighted = highlightedPlayerId === player.id;
            const streak = consecutiveRestByPlayerId.get(player.id) ?? 1;
            const gamesCount = gamesCountByPlayerId.get(player.id) ?? 0;
            const playerLabel = formatPlayerLabel(player);
            const isNumberOnly = isDefaultPlayerLabel(player);
            const showTier = balanceTiers && player.tier !== undefined;
            const exceedsAllowed = streak > allowedLimit;
            const showStreakBadge = streak >= 2 || exceedsAllowed;

            const labelParts = [
              playerLabel,
              showTier ? player.tier : null,
              `(${gamesCount}試合)`,
              showStreakBadge ? `${streak}連続休` : null,
              !player.active ? '休憩中' : null,
              isNumberOnly ? player.name : null,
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
                  'inline-flex min-h-[44px] max-w-full min-w-[44px] flex-wrap items-center gap-1.5 rounded-full border px-3.5 py-1.5 text-left text-sm transition-colors duration-150 motion-reduce:transition-none',
                  isHighlighted
                    ? 'border-primary bg-primary text-surface-card ring-primary ring-2'
                    : 'border-border-subtle bg-surface-card text-ink-primary hover:bg-surface',
                )}
              >
                <span className="max-w-full truncate font-semibold tabular-nums">
                  {playerLabel}
                </span>
                {showTier ? (
                  <>
                    {' '}
                    <span
                      className={cn(
                        'shrink-0 rounded-full px-1.5 py-0.5 font-mono text-[10px] font-bold',
                        isHighlighted
                          ? 'bg-surface-card/20 text-surface-card'
                          : 'bg-surface-subtle text-ink-secondary',
                      )}
                    >
                      {player.tier}
                    </span>
                  </>
                ) : null}{' '}
                <span
                  className={cn(
                    'shrink-0 text-xs tabular-nums',
                    isHighlighted
                      ? 'text-surface-card/85'
                      : 'text-ink-secondary',
                  )}
                >
                  ({gamesCount}試合)
                </span>
                {showStreakBadge ? (
                  <>
                    {' '}
                    <span
                      className={cn(
                        'shrink-0 rounded-full px-2 py-0.5 font-mono text-[11px] font-bold tabular-nums',
                        exceedsAllowed
                          ? 'bg-danger text-white'
                          : 'bg-resting-bg text-resting-ink',
                      )}
                    >
                      {streak}連続休
                    </span>
                  </>
                ) : null}
                {!player.active ? (
                  <>
                    {' '}
                    <span className="bg-resting-bg text-resting-ink shrink-0 rounded-full px-2 py-0.5 text-[11px] font-bold">
                      休憩中
                    </span>
                  </>
                ) : null}
              </button>
            );
          })}
        </div>
      ) : null}

      {pausedPlayers.length > 0 ? (
        <div className="border-border-subtle flex flex-wrap items-center gap-2 border-t pt-2.5">
          <span className="bg-resting-bg text-resting-ink inline-flex shrink-0 items-center rounded-full px-2.5 py-0.5 text-xs font-bold">
            休憩中
          </span>

          {pausedPlayers.map((player) => {
            const isHighlighted = highlightedPlayerId === player.id;
            const gamesCount = gamesCountByPlayerId.get(player.id) ?? 0;
            const playerLabel = formatPlayerLabel(player);
            const isNumberOnly = isDefaultPlayerLabel(player);
            const ariaLabel = isNumberOnly
              ? `${playerLabel} (${gamesCount}試合) 休憩中 ${player.name}`
              : `${playerLabel} (${gamesCount}試合) 休憩中`;

            return (
              <button
                key={player.id}
                type="button"
                onClick={() => onToggleHighlight(player.id)}
                aria-pressed={isHighlighted}
                aria-label={ariaLabel}
                data-highlighted={isHighlighted ? 'true' : 'false'}
                className={cn(
                  'inline-flex min-h-[44px] max-w-full min-w-[44px] items-center gap-1.5 rounded-full border px-3 py-1.5 text-left text-sm transition-colors duration-150 motion-reduce:transition-none',
                  isHighlighted
                    ? 'border-primary bg-primary text-surface-card ring-primary ring-2'
                    : 'border-border-subtle bg-surface-card/90 text-ink-secondary hover:bg-surface-card',
                )}
              >
                <span className="min-w-0 truncate font-medium tabular-nums">
                  {playerLabel}
                </span>{' '}
                <span
                  className={cn(
                    'shrink-0 text-xs tabular-nums',
                    isHighlighted
                      ? 'text-surface-card/85'
                      : 'text-ink-secondary',
                  )}
                >
                  ({gamesCount}試合)
                </span>
              </button>
            );
          })}
        </div>
      ) : null}
    </section>
  );
}
