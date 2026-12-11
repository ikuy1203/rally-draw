import { useState } from 'react';
import * as Dialog from '@radix-ui/react-dialog';
import { Minus, Plus, Trash2, X } from 'lucide-react';
import { type CourtMatch, MAX_SCORE_VALUE, type Player } from '@/domain';
import { cn } from '@/shared/lib/cn';
import type { Translations } from '@/state';

interface ScoreEntryModalProps {
  readonly match: CourtMatch | null;
  readonly roundIndex: number;
  readonly playerById: ReadonlyMap<string, Player>;
  readonly onSave: (
    roundIndex: number,
    matchId: string,
    teamAScore: number,
    teamBScore: number,
  ) => void;
  readonly onClear: (roundIndex: number, matchId: string) => void;
  readonly onClose: () => void;
  readonly t: Translations['match'];
}

interface ScoreEntryFormProps {
  readonly match: CourtMatch;
  readonly roundIndex: number;
  readonly playerById: ReadonlyMap<string, Player>;
  readonly onSave: (
    roundIndex: number,
    matchId: string,
    teamAScore: number,
    teamBScore: number,
  ) => void;
  readonly onClear: (roundIndex: number, matchId: string) => void;
  readonly onClose: () => void;
  readonly t: Translations['match'];
}

function parseScoreInput(value: string): number | null {
  const trimmed = value.trim();

  if (trimmed.length === 0 || !/^\d+$/.test(trimmed)) {
    return null;
  }

  const parsed = Number.parseInt(trimmed, 10);

  if (!Number.isInteger(parsed) || parsed < 0 || parsed > MAX_SCORE_VALUE) {
    return null;
  }

  return parsed;
}

function formatTeamNames(
  playerIds: readonly string[],
  playerById: ReadonlyMap<string, Player>,
): string {
  return playerIds.map((id) => playerById.get(id)?.name ?? id).join(' / ');
}

function ScoreEntryForm({
  match,
  roundIndex,
  playerById,
  onSave,
  onClear,
  onClose,
  t,
}: ScoreEntryFormProps) {
  const [scoreAInput, setScoreAInput] = useState(
    String(match.score?.teamAScore ?? 0),
  );
  const [scoreBInput, setScoreBInput] = useState(
    String(match.score?.teamBScore ?? 0),
  );

  const parsedA = parseScoreInput(scoreAInput);
  const parsedB = parseScoreInput(scoreBInput);
  const canSave = parsedA !== null && parsedB !== null;

  const teamANames = formatTeamNames(match.teamA.playerIds, playerById);
  const teamBNames = formatTeamNames(match.teamB.playerIds, playerById);

  const adjustScore = (
    setter: (next: string) => void,
    currentText: string,
    delta: number,
  ) => {
    const current = parseScoreInput(currentText) ?? 0;
    const next = Math.min(MAX_SCORE_VALUE, Math.max(0, current + delta));
    setter(String(next));
  };

  const handleSubmit = (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault();

    if (parsedA === null || parsedB === null) {
      return;
    }

    onSave(roundIndex, match.matchId, parsedA, parsedB);
    onClose();
  };

  return (
    <form onSubmit={handleSubmit} className="flex flex-col gap-4">
      <div className="flex items-start justify-between gap-3">
        <div className="flex flex-col gap-1">
          <Dialog.Title className="text-headline-md text-ink-primary dark:text-dark-ink font-bold">
            {t.formatScoreDialogTitle(match.courtId)}
          </Dialog.Title>
          <Dialog.Description className="text-label-md text-ink-secondary dark:text-dark-ink-muted font-normal">
            {teamANames} {t.vs} {teamBNames}
          </Dialog.Description>
        </div>

        <Dialog.Close asChild>
          <button
            type="button"
            aria-label={t.scoreCancel}
            className="bg-surface-subtle text-ink-primary hover:bg-border-subtle/60 dark:bg-dark-surface-elevated dark:text-dark-ink dark:hover:bg-dark-border inline-flex min-h-[44px] min-w-[44px] shrink-0 items-center justify-center rounded-full transition-colors duration-150"
          >
            <X className="h-5 w-5" aria-hidden="true" />
          </button>
        </Dialog.Close>
      </div>

      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
        <div className="border-border-subtle bg-surface dark:border-dark-border dark:bg-dark-surface-elevated flex flex-col items-center gap-2.5 rounded-md border p-3">
          <div className="text-center">
            <div className="text-body-sm text-ink-primary dark:text-dark-ink font-bold tracking-wide uppercase">
              {t.teamA}
            </div>
            <div className="text-body-sm text-ink-secondary dark:text-dark-ink-muted">
              {teamANames}
            </div>
          </div>

          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => adjustScore(setScoreAInput, scoreAInput, -1)}
              aria-label={`${t.teamA} -1`}
              className="border-border-subtle bg-surface-card text-ink-primary hover:bg-surface-subtle dark:border-dark-border dark:bg-dark-card dark:text-dark-ink dark:hover:bg-dark-border inline-flex min-h-[44px] min-w-[44px] items-center justify-center rounded-md border transition-colors duration-150"
            >
              <Minus className="h-4 w-4" aria-hidden="true" />
            </button>

            <input
              id="score-input-team-a"
              type="number"
              inputMode="numeric"
              min={0}
              max={MAX_SCORE_VALUE}
              aria-label={t.teamA}
              value={scoreAInput}
              onChange={(event) => setScoreAInput(event.target.value)}
              className="border-border-subtle bg-surface-card text-ink-primary text-mono-score dark:border-dark-border dark:bg-dark-card dark:text-dark-ink min-h-[44px] w-20 rounded-md border py-2 text-center font-mono font-bold tabular-nums"
            />

            <button
              type="button"
              onClick={() => adjustScore(setScoreAInput, scoreAInput, 1)}
              aria-label={`${t.teamA} +1`}
              className="border-border-subtle bg-surface-card text-ink-primary hover:bg-surface-subtle dark:border-dark-border dark:bg-dark-card dark:text-dark-ink dark:hover:bg-dark-border inline-flex min-h-[44px] min-w-[44px] items-center justify-center rounded-md border transition-colors duration-150"
            >
              <Plus className="h-4 w-4" aria-hidden="true" />
            </button>
          </div>

          <div className="flex items-center gap-2">
            {[15, 21].map((preset) => (
              <button
                key={preset}
                type="button"
                onClick={() => setScoreAInput(String(preset))}
                aria-label={`${t.teamA} ${preset}`}
                className={cn(
                  'text-label-md inline-flex min-h-[44px] min-w-[44px] items-center justify-center rounded-full border px-3 font-mono font-bold tabular-nums transition-colors duration-150 motion-reduce:transition-none',
                  parsedA === preset
                    ? 'border-primary bg-primary text-secondary dark:border-secondary dark:bg-secondary dark:text-dark-bg'
                    : 'border-border-subtle bg-surface-card text-ink-primary hover:bg-surface-subtle dark:border-dark-border dark:bg-dark-card dark:text-dark-ink dark:hover:bg-dark-border',
                )}
              >
                {preset}
              </button>
            ))}
          </div>
        </div>

        <div className="border-border-subtle bg-surface dark:border-dark-border dark:bg-dark-surface-elevated flex flex-col items-center gap-2.5 rounded-md border p-3">
          <div className="text-center">
            <div className="text-body-sm text-ink-primary dark:text-dark-ink font-bold tracking-wide uppercase">
              {t.teamB}
            </div>
            <div className="text-body-sm text-ink-secondary dark:text-dark-ink-muted">
              {teamBNames}
            </div>
          </div>

          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => adjustScore(setScoreBInput, scoreBInput, -1)}
              aria-label={`${t.teamB} -1`}
              className="border-border-subtle bg-surface-card text-ink-primary hover:bg-surface-subtle dark:border-dark-border dark:bg-dark-card dark:text-dark-ink dark:hover:bg-dark-border inline-flex min-h-[44px] min-w-[44px] items-center justify-center rounded-md border transition-colors duration-150"
            >
              <Minus className="h-4 w-4" aria-hidden="true" />
            </button>

            <input
              id="score-input-team-b"
              type="number"
              inputMode="numeric"
              min={0}
              max={MAX_SCORE_VALUE}
              aria-label={t.teamB}
              value={scoreBInput}
              onChange={(event) => setScoreBInput(event.target.value)}
              className="border-border-subtle bg-surface-card text-ink-primary text-mono-score dark:border-dark-border dark:bg-dark-card dark:text-dark-ink min-h-[44px] w-20 rounded-md border py-2 text-center font-mono font-bold tabular-nums"
            />

            <button
              type="button"
              onClick={() => adjustScore(setScoreBInput, scoreBInput, 1)}
              aria-label={`${t.teamB} +1`}
              className="border-border-subtle bg-surface-card text-ink-primary hover:bg-surface-subtle dark:border-dark-border dark:bg-dark-card dark:text-dark-ink dark:hover:bg-dark-border inline-flex min-h-[44px] min-w-[44px] items-center justify-center rounded-md border transition-colors duration-150"
            >
              <Plus className="h-4 w-4" aria-hidden="true" />
            </button>
          </div>

          <div className="flex items-center gap-2">
            {[15, 21].map((preset) => (
              <button
                key={preset}
                type="button"
                onClick={() => setScoreBInput(String(preset))}
                aria-label={`${t.teamB} ${preset}`}
                className={cn(
                  'text-label-md inline-flex min-h-[44px] min-w-[44px] items-center justify-center rounded-full border px-3 font-mono font-bold tabular-nums transition-colors duration-150 motion-reduce:transition-none',
                  parsedB === preset
                    ? 'border-primary bg-primary text-secondary dark:border-secondary dark:bg-secondary dark:text-dark-bg'
                    : 'border-border-subtle bg-surface-card text-ink-primary hover:bg-surface-subtle dark:border-dark-border dark:bg-dark-card dark:text-dark-ink dark:hover:bg-dark-border',
                )}
              >
                {preset}
              </button>
            ))}
          </div>
        </div>
      </div>

      <div className="flex flex-wrap items-center justify-end gap-2 pt-1">
        {match.score !== undefined ? (
          <button
            type="button"
            onClick={() => {
              onClear(roundIndex, match.matchId);
              onClose();
            }}
            className="bg-danger text-label-md mr-auto inline-flex min-h-[44px] items-center gap-1.5 rounded-md px-3.5 py-2 font-bold text-white transition-colors duration-150 hover:bg-red-800 motion-reduce:transition-none"
          >
            <Trash2 className="h-4 w-4 shrink-0" aria-hidden="true" />
            <span>{t.clearScore}</span>
          </button>
        ) : null}

        <Dialog.Close asChild>
          <button
            type="button"
            className="border-border-subtle bg-surface-subtle text-ink-primary text-label-md hover:bg-border-subtle/60 dark:border-dark-border dark:bg-dark-surface-elevated dark:text-dark-ink dark:hover:bg-dark-border inline-flex min-h-[44px] items-center rounded-md border px-4 py-2 font-semibold transition-colors duration-150"
          >
            {t.scoreCancel}
          </button>
        </Dialog.Close>

        <button
          type="submit"
          disabled={!canSave}
          className="bg-primary text-secondary text-body-md hover:bg-primary/90 dark:bg-secondary dark:text-dark-bg dark:hover:bg-secondary/90 inline-flex min-h-[44px] items-center rounded-md px-5 py-2 font-bold transition-colors duration-150 disabled:cursor-not-allowed disabled:opacity-45 motion-reduce:transition-none"
        >
          {t.scoreSave}
        </button>
      </div>
    </form>
  );
}

export function ScoreEntryModal({
  match,
  roundIndex,
  playerById,
  onSave,
  onClear,
  onClose,
  t,
}: ScoreEntryModalProps) {
  return (
    <Dialog.Root
      open={match !== null}
      onOpenChange={(open) => {
        if (!open) {
          onClose();
        }
      }}
    >
      <Dialog.Portal>
        <Dialog.Overlay className="bg-dark-bg/75 fixed inset-0 z-50 backdrop-blur-xs" />
        <Dialog.Content className="border-border-subtle bg-surface-card dark:border-dark-border dark:bg-dark-card fixed top-1/2 left-1/2 z-50 max-h-[calc(100dvh-2rem)] w-[calc(100%-2rem)] max-w-md -translate-x-1/2 -translate-y-1/2 overflow-y-auto rounded-xl border p-5 shadow-xl focus:outline-none">
          {match !== null ? (
            <ScoreEntryForm
              key={`${roundIndex}-${match.matchId}-${match.score?.updatedAt ?? 'new'}`}
              match={match}
              roundIndex={roundIndex}
              playerById={playerById}
              onSave={onSave}
              onClear={onClear}
              onClose={onClose}
              t={t}
            />
          ) : null}
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}
