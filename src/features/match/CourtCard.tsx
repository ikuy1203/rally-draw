import { Edit3 } from 'lucide-react';
import type { CourtMatch, MatchMode, Player } from '@/domain';
import type { Translations } from '@/state';
import { BadmintonCourtGraphic } from './BadmintonCourtGraphic';

interface CourtCardProps {
  readonly match: CourtMatch;
  readonly mode: MatchMode;
  readonly playerById: ReadonlyMap<string, Player>;
  readonly gamesCountByPlayerId: ReadonlyMap<string, number>;
  readonly highlightedPlayerId: string | null;
  readonly onToggleHighlight: (playerId: string) => void;
  readonly onOpenScoreModal: (match: CourtMatch) => void;
  readonly t: Translations['match'];
}

function resolvePlayers(
  playerIds: readonly string[],
  playerById: ReadonlyMap<string, Player>,
): Player[] {
  return playerIds.map(
    (id) =>
      playerById.get(id) ?? {
        id,
        number: 0,
        name: id,
        active: false,
      },
  );
}

export function CourtCard({
  match,
  mode,
  playerById,
  gamesCountByPlayerId,
  highlightedPlayerId,
  onToggleHighlight,
  onOpenScoreModal,
  t,
}: CourtCardProps) {
  const teamAPlayers = resolvePlayers(match.teamA.playerIds, playerById);
  const teamBPlayers = resolvePlayers(match.teamB.playerIds, playerById);
  const isScored = match.score !== undefined;

  return (
    <article
      data-court={match.courtId}
      aria-label={match.courtId}
      className="bg-court-surface text-court-line flex flex-col overflow-hidden rounded-md border border-emerald-900 dark:border-emerald-700"
    >
      <header className="flex flex-wrap items-center justify-between gap-2 border-b border-white/15 bg-emerald-900 px-3 py-2.5">
        <div className="flex items-center gap-2">
          <span className="bg-secondary text-primary text-mono-badge inline-flex items-center rounded-sm px-2.5 py-1 font-mono font-bold tracking-wider tabular-nums">
            {match.courtId}
          </span>
          <span className="text-body-sm text-court-line font-semibold">
            {mode === 'doubles' ? t.doublesBadge : t.singlesBadge}
          </span>
        </div>

        <div className="flex items-center gap-2">
          {match.score !== undefined ? (
            <span
              data-testid={`court-score-${match.courtId}`}
              className="bg-primary text-secondary text-label-md inline-flex items-center rounded-sm px-2.5 py-1 font-mono font-bold tabular-nums"
            >
              {match.score.teamAScore} - {match.score.teamBScore}
            </span>
          ) : null}

          <button
            type="button"
            onClick={() => onOpenScoreModal(match)}
            aria-label={`${match.courtId} ${isScored ? t.editScore : t.recordScore}`}
            className={
              isScored
                ? 'text-court-line text-label-md inline-flex min-h-[44px] items-center gap-1.5 rounded-md border border-white/30 bg-white/15 px-3 py-2 font-semibold transition-colors duration-150 hover:bg-white/25 motion-reduce:transition-none'
                : 'bg-primary text-secondary text-label-md hover:bg-primary/90 inline-flex min-h-[44px] items-center gap-1.5 rounded-md px-3 py-2 font-bold transition-colors duration-150 motion-reduce:transition-none'
            }
          >
            <Edit3 className="h-4 w-4 shrink-0" aria-hidden="true" />
            <span>{isScored ? t.editScore : t.recordScore}</span>
          </button>
        </div>
      </header>

      <div className="p-3">
        <BadmintonCourtGraphic
          mode={mode}
          teamAPlayers={teamAPlayers}
          teamBPlayers={teamBPlayers}
          score={match.score}
          highlightedPlayerId={highlightedPlayerId}
          gamesCountByPlayerId={gamesCountByPlayerId}
          onToggleHighlight={onToggleHighlight}
          t={t}
        />
      </div>
    </article>
  );
}
