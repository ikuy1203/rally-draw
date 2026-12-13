import { ClipboardCheck, Pencil } from 'lucide-react';
import type { CourtMatch, Player } from '@/domain';
import { cn } from '@/shared/lib/cn';
import { formatCourtName, formatPlayerDisplayName } from '@/state';

export interface CompletedMatchEntry {
  readonly roundIndex: number;
  readonly match: CourtMatch;
}

export interface CompletedMatchesListProps {
  readonly completedMatches: readonly CompletedMatchEntry[];
  readonly playerById: ReadonlyMap<string, Player>;
  readonly onEditMatch: (roundIndex: number, matchId: string) => void;
}

export function CompletedMatchesList({
  completedMatches,
  playerById,
  onEditMatch,
}: CompletedMatchesListProps) {
  const formatTeam = (ids: readonly string[]) =>
    ids
      .map((id) => {
        const player = playerById.get(id);

        return player ? formatPlayerDisplayName(player) : id;
      })
      .join(' / ');

  return (
    <section
      aria-labelledby="completed-matches-heading"
      className="flex flex-col gap-2.5"
    >
      <div className="flex items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <ClipboardCheck
            className="text-primary h-4 w-4 shrink-0"
            aria-hidden="true"
          />
          <h2
            id="completed-matches-heading"
            className="text-headline-md text-ink-primary font-bold"
          >
            記録済みスコア
          </h2>
        </div>

        <span className="text-mono-badge text-ink-secondary font-mono font-bold tabular-nums">
          {completedMatches.length}試合
        </span>
      </div>

      {completedMatches.length === 0 ? (
        <div className="border-border-subtle bg-surface-subtle/60 flex flex-col items-center justify-center gap-1.5 rounded-2xl border px-4 py-7 text-center">
          <ClipboardCheck
            className="text-ink-secondary h-7 w-7"
            aria-hidden="true"
          />
          <p className="text-body-md text-ink-secondary font-medium">
            記録済みのスコアはまだありません
          </p>
        </div>
      ) : (
        <div className="flex flex-col gap-2">
          {completedMatches.map(({ roundIndex, match }) => {
            const score = match.score;

            if (!score) {
              return null;
            }

            const courtName = formatCourtName(match.courtId);
            const roundLabel = `第${roundIndex + 1}試合`;
            const teamANames = formatTeam(match.teamA.playerIds);
            const teamBNames = formatTeam(match.teamB.playerIds);
            const teamAWon = score.teamAScore > score.teamBScore;
            const teamBWon = score.teamBScore > score.teamAScore;

            return (
              <article
                key={`${roundIndex}-${match.matchId}`}
                data-testid={`completed-match-${roundIndex}-${match.matchId}`}
                className="border-border-subtle bg-surface-card flex flex-col gap-2 rounded-2xl border p-3.5"
              >
                <header className="flex items-center justify-between gap-2">
                  <div className="flex items-center gap-2">
                    <span className="bg-primary text-surface-card rounded-md px-2 py-0.5 text-xs font-bold">
                      {courtName}
                    </span>
                    <span className="text-label-sm text-ink-secondary font-semibold tabular-nums">
                      {roundLabel}
                    </span>
                  </div>

                  <div className="text-mono-timer text-ink-primary font-mono font-bold tabular-nums">
                    <span className={cn(teamAWon && 'text-primary')}>
                      {score.teamAScore}
                    </span>
                    <span className="text-ink-secondary mx-1.5">-</span>
                    <span className={cn(teamBWon && 'text-primary')}>
                      {score.teamBScore}
                    </span>
                  </div>
                </header>

                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="text-body-sm flex min-w-0 flex-1 flex-wrap items-center gap-x-2 gap-y-1">
                    <span
                      className={cn(
                        'truncate',
                        teamAWon
                          ? 'text-ink-primary font-semibold'
                          : 'text-ink-secondary',
                      )}
                    >
                      {teamANames}
                    </span>
                    <span className="text-label-sm text-ink-secondary font-semibold">
                      VS
                    </span>
                    <span
                      className={cn(
                        'truncate',
                        teamBWon
                          ? 'text-ink-primary font-semibold'
                          : 'text-ink-secondary',
                      )}
                    >
                      {teamBNames}
                    </span>
                  </div>

                  <button
                    type="button"
                    onClick={() => onEditMatch(roundIndex, match.matchId)}
                    aria-label={`${roundLabel} ${courtName} スコア編集`}
                    className="border-border-subtle bg-surface-subtle text-ink-primary hover:bg-border-subtle/50 inline-flex min-h-[44px] shrink-0 items-center gap-1.5 rounded-xl border px-3 text-xs font-semibold transition-colors duration-150"
                  >
                    <Pencil className="h-3.5 w-3.5" aria-hidden="true" />
                    <span>スコア編集</span>
                  </button>
                </div>
              </article>
            );
          })}
        </div>
      )}
    </section>
  );
}
