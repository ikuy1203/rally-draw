import { ClipboardCheck, Pencil } from 'lucide-react';
import type { CourtMatch, Player } from '@/domain';
import { cn } from '@/shared/lib/cn';
import type { Translations } from '@/state';

export interface CompletedMatchEntry {
  readonly roundIndex: number;
  readonly match: CourtMatch;
}

export interface CompletedMatchesListProps {
  readonly completedMatches: readonly CompletedMatchEntry[];
  readonly playerById: ReadonlyMap<string, Player>;
  readonly t: Translations;
  readonly onEditMatch: (roundIndex: number, matchId: string) => void;
}

export function CompletedMatchesList({
  completedMatches,
  playerById,
  t,
  onEditMatch,
}: CompletedMatchesListProps) {
  const formatTeam = (ids: readonly string[]) =>
    ids.map((id) => playerById.get(id)?.name ?? id).join(' / ');

  return (
    <section
      aria-labelledby="completed-matches-heading"
      className="flex flex-col gap-3"
    >
      <div className="flex items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <ClipboardCheck
            className="text-ink-primary dark:text-secondary h-5 w-5 shrink-0"
            aria-hidden="true"
          />
          <h2
            id="completed-matches-heading"
            className="text-headline-md text-ink-primary dark:text-dark-ink font-bold"
          >
            {t.history.completedMatchesTitle}
          </h2>
        </div>

        <span className="text-mono-badge text-ink-secondary dark:text-dark-ink-muted font-mono font-bold tabular-nums">
          {t.history.formatCompletedCount(completedMatches.length)}
        </span>
      </div>

      {completedMatches.length === 0 ? (
        <div className="border-border-subtle bg-surface-card dark:border-dark-border dark:bg-dark-card flex flex-col items-center justify-center gap-2 rounded-lg border px-4 py-8 text-center">
          <ClipboardCheck
            className="text-ink-secondary dark:text-dark-ink-muted h-8 w-8"
            aria-hidden="true"
          />
          <p className="text-body-md text-ink-secondary dark:text-dark-ink-muted font-medium">
            {t.history.noCompletedMatches}
          </p>
        </div>
      ) : (
        <div className="flex flex-col gap-2.5">
          {completedMatches.map(({ roundIndex, match }) => {
            const score = match.score;

            if (!score) {
              return null;
            }

            const teamANames = formatTeam(match.teamA.playerIds);
            const teamBNames = formatTeam(match.teamB.playerIds);
            const teamAWon = score.teamAScore > score.teamBScore;
            const teamBWon = score.teamBScore > score.teamAScore;
            const roundLabel = t.match.formatRoundTab(roundIndex + 1);

            return (
              <article
                key={`${roundIndex}-${match.matchId}`}
                data-testid={`completed-match-${roundIndex}-${match.matchId}`}
                className="border-border-subtle bg-surface-card dark:border-dark-border dark:bg-dark-card flex flex-col gap-2.5 rounded-md border p-4"
              >
                <header className="flex items-center justify-between gap-2">
                  <div className="flex items-center gap-2">
                    <span className="text-mono-badge bg-court-surface text-court-line rounded-sm px-2 py-1 font-mono font-bold tabular-nums">
                      {match.courtId}
                    </span>
                    <span className="text-label-sm text-ink-secondary dark:text-dark-ink-muted font-semibold">
                      {roundLabel}
                    </span>
                  </div>

                  <div className="text-mono-score text-ink-primary dark:text-dark-ink font-mono font-bold tabular-nums">
                    <span
                      className={cn(
                        teamAWon && 'text-emerald-700 dark:text-emerald-400',
                      )}
                    >
                      {score.teamAScore}
                    </span>
                    <span className="text-ink-secondary dark:text-dark-ink-muted mx-1.5">
                      -
                    </span>
                    <span
                      className={cn(
                        teamBWon && 'text-emerald-700 dark:text-emerald-400',
                      )}
                    >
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
                          ? 'text-ink-primary dark:text-dark-ink font-semibold'
                          : 'text-ink-secondary dark:text-dark-ink-muted',
                      )}
                    >
                      {teamANames}
                    </span>
                    <span className="text-label-sm text-ink-secondary dark:text-dark-ink-muted font-semibold">
                      {t.match.vs}
                    </span>
                    <span
                      className={cn(
                        'truncate',
                        teamBWon
                          ? 'text-ink-primary dark:text-dark-ink font-semibold'
                          : 'text-ink-secondary dark:text-dark-ink-muted',
                      )}
                    >
                      {teamBNames}
                    </span>
                  </div>

                  <button
                    type="button"
                    onClick={() => onEditMatch(roundIndex, match.matchId)}
                    aria-label={`${roundLabel} ${match.courtId} ${t.history.editScore}`}
                    className="border-border-subtle bg-surface-subtle text-ink-primary text-label-sm hover:bg-border-subtle/60 dark:border-dark-border dark:bg-dark-surface-elevated dark:text-dark-ink dark:hover:bg-dark-border inline-flex min-h-[44px] shrink-0 items-center gap-1.5 rounded-md border px-3 font-semibold transition-colors duration-150"
                  >
                    <Pencil className="h-3.5 w-3.5" aria-hidden="true" />
                    <span>{t.history.editScore}</span>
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
