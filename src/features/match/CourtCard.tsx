import type { CourtMatch, MatchMode, Player } from '@/domain';
import { cn } from '@/shared/lib/cn';
import {
  formatCourtName,
  formatPlayerLabel,
  isDefaultPlayerLabel,
  resolvePlayerById,
} from '@/state';

export interface CourtCardProps {
  readonly match: CourtMatch;
  readonly mode: MatchMode;
  readonly balanceTiers: boolean;
  readonly playerById: ReadonlyMap<string, Player>;
  readonly gamesCountByPlayerId: ReadonlyMap<string, number>;
  readonly highlightedPlayerId: string | null;
  readonly onToggleHighlight: (playerId: string) => void;
  readonly onOpenScoreModal: (match: CourtMatch) => void;
}

function resolvePlayers(
  playerIds: readonly string[],
  playerById: ReadonlyMap<string, Player>,
): Player[] {
  return playerIds.map((id) => resolvePlayerById(playerById, id));
}

interface PlayerSlotButtonProps {
  readonly player: Player;
  readonly gamesCount: number;
  readonly balanceTiers: boolean;
  readonly isHighlighted: boolean;
  readonly onToggleHighlight: (playerId: string) => void;
}

function PlayerSlotButton({
  player,
  gamesCount,
  balanceTiers,
  isHighlighted,
  onToggleHighlight,
}: PlayerSlotButtonProps) {
  const playerLabel = formatPlayerLabel(player);
  const isNumberOnly = isDefaultPlayerLabel(player);
  const showTier = balanceTiers && player.tier !== undefined;
  const ariaLabel = [
    playerLabel,
    showTier ? player.tier : null,
    `${gamesCount}試合`,
    isNumberOnly ? player.name : null,
  ]
    .filter((part): part is string => part !== null)
    .join(' ');

  return (
    <button
      type="button"
      onClick={() => onToggleHighlight(player.id)}
      aria-pressed={isHighlighted}
      aria-label={ariaLabel}
      data-highlighted={isHighlighted ? 'true' : 'false'}
      className={cn(
        'flex min-h-[44px] w-full min-w-[44px] items-center justify-between gap-1.5 rounded-xl px-2.5 py-2 text-left transition-colors duration-150 motion-reduce:transition-none sm:px-3',
        isHighlighted
          ? 'bg-primary text-surface-card ring-primary ring-2'
          : 'bg-surface-subtle text-ink-primary hover:bg-border-subtle/50',
      )}
    >
      <span className="flex min-w-0 items-center gap-1.5">
        <span
          className={cn(
            'truncate tabular-nums',
            isNumberOnly
              ? 'font-mono text-base font-bold'
              : 'text-sm font-semibold sm:text-[15px]',
          )}
        >
          {playerLabel}
        </span>

        {showTier ? (
          <>
            {' '}
            <span
              className={cn(
                'inline-flex shrink-0 items-center rounded-full px-1.5 py-0.5 font-mono text-[10px] font-bold',
                isHighlighted
                  ? 'bg-surface-card/20 text-surface-card'
                  : 'border-border-subtle bg-surface-card text-ink-secondary border',
              )}
            >
              {player.tier}
            </span>
          </>
        ) : null}
      </span>{' '}
      <span
        className={cn(
          'shrink-0 text-xs tabular-nums',
          isHighlighted ? 'text-surface-card/90' : 'text-ink-secondary',
        )}
      >
        {gamesCount}試合
      </span>
    </button>
  );
}

export function CourtCard({
  match,
  mode,
  balanceTiers,
  playerById,
  gamesCountByPlayerId,
  highlightedPlayerId,
  onToggleHighlight,
  onOpenScoreModal,
}: CourtCardProps) {
  const teamAPlayers = resolvePlayers(match.teamA.playerIds, playerById);
  const teamBPlayers = resolvePlayers(match.teamB.playerIds, playerById);
  const courtName = formatCourtName(match.courtId);
  const isDoubles = mode === 'doubles';

  return (
    <article
      data-court={match.courtId}
      aria-label={courtName}
      className="border-border-subtle bg-surface-card flex flex-col gap-3.5 rounded-2xl border p-4"
    >
      <div className="flex items-center justify-between gap-2">
        <span className="bg-primary text-surface-card inline-flex items-center rounded-lg px-2.5 py-1 text-xs font-bold tabular-nums">
          {courtName}
        </span>

        {match.score !== undefined ? (
          <button
            type="button"
            onClick={() => onOpenScoreModal(match)}
            data-testid={`court-score-${match.courtId}`}
            aria-label={`${match.score.teamAScore} - ${match.score.teamBScore}（${courtName} スコア編集）`}
            className="bg-primary-subtle text-primary hover:bg-primary-subtle/80 inline-flex min-h-[44px] min-w-[44px] items-center justify-center rounded-full px-3.5 font-mono text-sm font-bold tabular-nums transition-colors duration-150 motion-reduce:transition-none"
          >
            {match.score.teamAScore} - {match.score.teamBScore}
          </button>
        ) : (
          <button
            type="button"
            onClick={() => onOpenScoreModal(match)}
            aria-label={`${courtName} スコア入力`}
            className="border-border-subtle bg-surface-card text-ink-primary hover:bg-surface-subtle inline-flex min-h-[44px] min-w-[44px] items-center justify-center rounded-xl border px-3.5 text-sm font-semibold transition-colors duration-150 motion-reduce:transition-none"
          >
            スコア入力
          </button>
        )}
      </div>

      <div className="flex flex-col gap-2.5">
        <div
          role="group"
          aria-label="上段"
          className={cn(
            'grid gap-2',
            isDoubles ? 'grid-cols-2' : 'grid-cols-1',
          )}
        >
          {teamAPlayers.map((player) => (
            <PlayerSlotButton
              key={player.id}
              player={player}
              gamesCount={gamesCountByPlayerId.get(player.id) ?? 0}
              balanceTiers={balanceTiers}
              isHighlighted={highlightedPlayerId === player.id}
              onToggleHighlight={onToggleHighlight}
            />
          ))}
        </div>

        <div className="relative flex items-center justify-center py-1">
          <div
            className="border-border-subtle w-full border-t border-dashed"
            aria-hidden="true"
          />
          <span className="border-border-subtle bg-surface-card text-ink-secondary absolute rounded-full border px-2.5 py-0.5 font-mono text-[11px] font-bold">
            VS
          </span>
        </div>

        <div
          role="group"
          aria-label="下段"
          className={cn(
            'grid gap-2',
            isDoubles ? 'grid-cols-2' : 'grid-cols-1',
          )}
        >
          {teamBPlayers.map((player) => (
            <PlayerSlotButton
              key={player.id}
              player={player}
              gamesCount={gamesCountByPlayerId.get(player.id) ?? 0}
              balanceTiers={balanceTiers}
              isHighlighted={highlightedPlayerId === player.id}
              onToggleHighlight={onToggleHighlight}
            />
          ))}
        </div>
      </div>
    </article>
  );
}
