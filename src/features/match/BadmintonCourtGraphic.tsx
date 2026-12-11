import type { MatchMode, MatchScore, Player } from '@/domain';
import { cn } from '@/shared/lib/cn';
import type { Translations } from '@/state';

interface BadmintonCourtGraphicProps {
  readonly mode: MatchMode;
  readonly teamAPlayers: readonly Player[];
  readonly teamBPlayers: readonly Player[];
  readonly score?: MatchScore;
  readonly highlightedPlayerId: string | null;
  readonly gamesCountByPlayerId: ReadonlyMap<string, number>;
  readonly onToggleHighlight: (playerId: string) => void;
  readonly t: Translations['match'];
}

interface PlayerPillProps {
  readonly player: Player;
  readonly gamesCount: number;
  readonly isHighlighted: boolean;
  readonly onToggleHighlight: (playerId: string) => void;
  readonly t: Translations['match'];
}

function PlayerPill({
  player,
  gamesCount,
  isHighlighted,
  onToggleHighlight,
  t,
}: PlayerPillProps) {
  const gamesText = t.formatGamesPlayed(gamesCount);
  const ariaLabel =
    player.tier !== undefined
      ? `${player.name} (${player.tier}) ${gamesText}`
      : `${player.name} ${gamesText}`;

  return (
    <button
      type="button"
      onClick={() => onToggleHighlight(player.id)}
      aria-pressed={isHighlighted}
      aria-label={ariaLabel}
      data-highlighted={isHighlighted ? 'true' : 'false'}
      className={cn(
        'flex min-h-[44px] w-full items-center justify-between gap-1.5 rounded-sm border px-2.5 py-2 text-left transition-all duration-150 motion-reduce:transition-none',
        isHighlighted
          ? 'border-secondary bg-primary text-secondary ring-secondary ring-offset-court-surface dark:bg-dark-bg dark:text-secondary ring-3 ring-offset-2'
          : 'border-court-line/90 bg-surface-card text-ink-primary hover:bg-surface dark:border-dark-border dark:bg-dark-card dark:text-dark-ink dark:hover:bg-dark-surface-elevated',
      )}
    >
      <span className="flex min-w-0 items-center gap-1.5">
        <span className="text-body-md truncate font-semibold">
          {player.name}
        </span>
        {player.tier !== undefined ? (
          <span
            className={cn(
              'inline-flex shrink-0 items-center rounded-full px-1.5 py-0.5 font-mono text-[10px] font-bold',
              isHighlighted
                ? 'bg-dark-surface-elevated text-dark-ink'
                : 'bg-surface-subtle text-ink-primary dark:bg-dark-surface-elevated dark:text-dark-ink',
            )}
          >
            {player.tier}
          </span>
        ) : null}
      </span>

      <span
        className={cn(
          'shrink-0 rounded-sm px-1.5 py-0.5 font-mono text-[11px] font-bold tabular-nums',
          isHighlighted
            ? 'bg-dark-surface-elevated text-dark-ink'
            : 'bg-surface-subtle text-ink-secondary dark:bg-dark-surface-elevated dark:text-dark-ink-muted',
        )}
      >
        {t.formatGamesPlayed(gamesCount)}
      </span>
    </button>
  );
}

export function BadmintonCourtGraphic({
  mode,
  teamAPlayers,
  teamBPlayers,
  score,
  highlightedPlayerId,
  gamesCountByPlayerId,
  onToggleHighlight,
  t,
}: BadmintonCourtGraphicProps) {
  const isDoubles = mode === 'doubles';

  return (
    <div className="border-court-line bg-court-surface relative overflow-hidden rounded-sm border-2 p-3">
      <svg
        aria-hidden="true"
        viewBox="0 0 200 260"
        preserveAspectRatio="none"
        className="pointer-events-none absolute inset-0 h-full w-full"
      >
        {/* Singles side lines */}
        <line
          x1="14"
          y1="0"
          x2="14"
          y2="260"
          stroke="rgba(255,255,255,0.45)"
          strokeWidth="1.25"
        />
        <line
          x1="186"
          y1="0"
          x2="186"
          y2="260"
          stroke="rgba(255,255,255,0.45)"
          strokeWidth="1.25"
        />
        {/* Doubles long service lines */}
        <line
          x1="0"
          y1="16"
          x2="200"
          y2="16"
          stroke="rgba(255,255,255,0.45)"
          strokeWidth="1.25"
        />
        <line
          x1="0"
          y1="244"
          x2="200"
          y2="244"
          stroke="rgba(255,255,255,0.45)"
          strokeWidth="1.25"
        />
        {/* Short service lines */}
        <line
          x1="0"
          y1="96"
          x2="200"
          y2="96"
          stroke="rgba(255,255,255,0.55)"
          strokeWidth="1.25"
        />
        <line
          x1="0"
          y1="164"
          x2="200"
          y2="164"
          stroke="rgba(255,255,255,0.55)"
          strokeWidth="1.25"
        />
        {/* Center service lines */}
        <line
          x1="100"
          y1="0"
          x2="100"
          y2="96"
          stroke="rgba(255,255,255,0.55)"
          strokeWidth="1.25"
        />
        <line
          x1="100"
          y1="164"
          x2="100"
          y2="260"
          stroke="rgba(255,255,255,0.55)"
          strokeWidth="1.25"
        />
      </svg>

      <div className="relative z-10 flex flex-col gap-2.5">
        <div className="flex flex-col gap-1.5">
          <div className="flex items-center justify-between">
            <span className="text-label-sm text-court-line font-bold tracking-wider uppercase">
              {t.teamA}
            </span>
            {score !== undefined ? (
              <span className="bg-primary text-secondary text-mono-badge rounded-sm px-2 py-0.5 font-mono font-bold tabular-nums">
                {score.teamAScore}
              </span>
            ) : null}
          </div>

          <div
            className={cn(
              'grid gap-2',
              isDoubles ? 'grid-cols-1 sm:grid-cols-2' : 'grid-cols-1',
            )}
          >
            {teamAPlayers.map((player) => (
              <PlayerPill
                key={player.id}
                player={player}
                gamesCount={gamesCountByPlayerId.get(player.id) ?? 0}
                isHighlighted={highlightedPlayerId === player.id}
                onToggleHighlight={onToggleHighlight}
                t={t}
              />
            ))}
          </div>
        </div>

        <div className="flex items-center gap-2 py-0.5" aria-hidden="true">
          <div className="flex-1 border-t-2 border-dashed border-white/85" />
          <span className="text-court-line rounded-full bg-emerald-900 px-2 py-0.5 font-mono text-[10px] font-bold tracking-widest uppercase">
            {t.net} · {t.vs}
          </span>
          <div className="flex-1 border-t-2 border-dashed border-white/85" />
        </div>

        <div className="flex flex-col gap-1.5">
          <div className="flex items-center justify-between">
            <span className="text-label-sm text-court-line font-bold tracking-wider uppercase">
              {t.teamB}
            </span>
            {score !== undefined ? (
              <span className="bg-primary text-secondary text-mono-badge rounded-sm px-2 py-0.5 font-mono font-bold tabular-nums">
                {score.teamBScore}
              </span>
            ) : null}
          </div>

          <div
            className={cn(
              'grid gap-2',
              isDoubles ? 'grid-cols-1 sm:grid-cols-2' : 'grid-cols-1',
            )}
          >
            {teamBPlayers.map((player) => (
              <PlayerPill
                key={player.id}
                player={player}
                gamesCount={gamesCountByPlayerId.get(player.id) ?? 0}
                isHighlighted={highlightedPlayerId === player.id}
                onToggleHighlight={onToggleHighlight}
                t={t}
              />
            ))}
          </div>
        </div>
      </div>
    </div>
  );
}
