import { type FormEvent, useState } from 'react';
import * as Dialog from '@radix-ui/react-dialog';
import { Minus, Plus, Trash2, X } from 'lucide-react';
import { type CourtMatch, MAX_SCORE_VALUE, type Player } from '@/domain';
import type { Translations } from '@/state';

export interface HistoryScoreModalProps {
  readonly open: boolean;
  readonly roundIndex: number | null;
  readonly match: CourtMatch | null;
  readonly playerById: ReadonlyMap<string, Player>;
  readonly t: Translations;
  readonly onSave: (
    roundIndex: number,
    matchId: string,
    teamAScore: number,
    teamBScore: number,
  ) => void;
  readonly onClear: (roundIndex: number, matchId: string) => void;
  readonly onClose: () => void;
}

interface ScoreModalFormProps {
  readonly roundIndex: number;
  readonly match: CourtMatch;
  readonly teamANames: string;
  readonly teamBNames: string;
  readonly t: Translations;
  readonly onSave: (
    roundIndex: number,
    matchId: string,
    teamAScore: number,
    teamBScore: number,
  ) => void;
  readonly onClear: (roundIndex: number, matchId: string) => void;
  readonly onClose: () => void;
}

function parseScoreInput(raw: string): number | null {
  if (raw.trim() === '') {
    return null;
  }

  const parsed = Number(raw);

  if (!Number.isInteger(parsed) || parsed < 0 || parsed > MAX_SCORE_VALUE) {
    return null;
  }

  return parsed;
}

function ScoreModalForm({
  roundIndex,
  match,
  teamANames,
  teamBNames,
  t,
  onSave,
  onClear,
  onClose,
}: ScoreModalFormProps) {
  const [scoreAInput, setScoreAInput] = useState(() =>
    String(match.score?.teamAScore ?? 0),
  );
  const [scoreBInput, setScoreBInput] = useState(() =>
    String(match.score?.teamBScore ?? 0),
  );

  const parsedA = parseScoreInput(scoreAInput);
  const parsedB = parseScoreInput(scoreBInput);
  const isValid = parsedA !== null && parsedB !== null;

  function stepScore(
    currentRaw: string,
    delta: number,
    setter: (value: string) => void,
  ) {
    const current = parseScoreInput(currentRaw) ?? 0;
    const next = Math.max(0, Math.min(MAX_SCORE_VALUE, current + delta));
    setter(String(next));
  }

  function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();

    if (parsedA === null || parsedB === null) {
      return;
    }

    onSave(roundIndex, match.matchId, parsedA, parsedB);
    onClose();
  }

  function handleClear() {
    onClear(roundIndex, match.matchId);
    onClose();
  }

  return (
    <form onSubmit={handleSubmit} className="flex flex-col gap-4">
      <div className="flex items-start justify-between gap-3">
        <div className="flex flex-col gap-1">
          <Dialog.Title className="text-headline-md text-ink-primary dark:text-dark-ink font-bold">
            {t.match.formatScoreDialogTitle(match.courtId)}
          </Dialog.Title>
          <Dialog.Description className="text-body-sm text-ink-secondary dark:text-dark-ink-muted">
            {t.match.formatRoundTab(roundIndex + 1)} · {teamANames} {t.match.vs}{' '}
            {teamBNames}
          </Dialog.Description>
        </div>

        <Dialog.Close asChild>
          <button
            type="button"
            aria-label={t.share.closeButton}
            className="bg-surface-subtle text-ink-primary hover:bg-border-subtle/60 dark:bg-dark-surface-elevated dark:text-dark-ink dark:hover:bg-dark-border inline-flex min-h-[44px] min-w-[44px] shrink-0 items-center justify-center rounded-full transition-colors duration-150"
          >
            <X className="h-5 w-5" aria-hidden="true" />
          </button>
        </Dialog.Close>
      </div>

      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
        <div className="bg-surface-subtle dark:bg-dark-surface-elevated flex flex-col items-center gap-2 rounded-md p-3">
          <label
            htmlFor="history-score-team-a"
            className="text-label-md text-ink-primary dark:text-dark-ink text-center font-semibold"
          >
            {t.match.teamA}
          </label>
          <span className="text-body-sm text-ink-secondary dark:text-dark-ink-muted line-clamp-1 text-center">
            {teamANames}
          </span>

          <div className="flex items-center gap-1.5">
            <button
              type="button"
              onClick={() => stepScore(scoreAInput, -1, setScoreAInput)}
              aria-label={`${t.match.teamA} -1`}
              className="border-border-subtle bg-surface-card text-ink-primary hover:bg-surface-subtle dark:border-dark-border dark:bg-dark-card dark:text-dark-ink dark:hover:bg-dark-border inline-flex min-h-[44px] min-w-[44px] items-center justify-center rounded-md border transition-colors duration-150"
            >
              <Minus className="h-4 w-4" aria-hidden="true" />
            </button>

            <input
              id="history-score-team-a"
              type="number"
              inputMode="numeric"
              min={0}
              max={MAX_SCORE_VALUE}
              value={scoreAInput}
              onChange={(event) => setScoreAInput(event.target.value)}
              className="text-mono-score border-border-subtle bg-surface-card text-ink-primary dark:border-dark-border dark:bg-dark-card dark:text-dark-ink min-h-[44px] w-20 rounded-md border py-1.5 text-center font-mono font-bold tabular-nums"
            />

            <button
              type="button"
              onClick={() => stepScore(scoreAInput, 1, setScoreAInput)}
              aria-label={`${t.match.teamA} +1`}
              className="border-border-subtle bg-surface-card text-ink-primary hover:bg-surface-subtle dark:border-dark-border dark:bg-dark-card dark:text-dark-ink dark:hover:bg-dark-border inline-flex min-h-[44px] min-w-[44px] items-center justify-center rounded-md border transition-colors duration-150"
            >
              <Plus className="h-4 w-4" aria-hidden="true" />
            </button>
          </div>
        </div>

        <div className="bg-surface-subtle dark:bg-dark-surface-elevated flex flex-col items-center gap-2 rounded-md p-3">
          <label
            htmlFor="history-score-team-b"
            className="text-label-md text-ink-primary dark:text-dark-ink text-center font-semibold"
          >
            {t.match.teamB}
          </label>
          <span className="text-body-sm text-ink-secondary dark:text-dark-ink-muted line-clamp-1 text-center">
            {teamBNames}
          </span>

          <div className="flex items-center gap-1.5">
            <button
              type="button"
              onClick={() => stepScore(scoreBInput, -1, setScoreBInput)}
              aria-label={`${t.match.teamB} -1`}
              className="border-border-subtle bg-surface-card text-ink-primary hover:bg-surface-subtle dark:border-dark-border dark:bg-dark-card dark:text-dark-ink dark:hover:bg-dark-border inline-flex min-h-[44px] min-w-[44px] items-center justify-center rounded-md border transition-colors duration-150"
            >
              <Minus className="h-4 w-4" aria-hidden="true" />
            </button>

            <input
              id="history-score-team-b"
              type="number"
              inputMode="numeric"
              min={0}
              max={MAX_SCORE_VALUE}
              value={scoreBInput}
              onChange={(event) => setScoreBInput(event.target.value)}
              className="text-mono-score border-border-subtle bg-surface-card text-ink-primary dark:border-dark-border dark:bg-dark-card dark:text-dark-ink min-h-[44px] w-20 rounded-md border py-1.5 text-center font-mono font-bold tabular-nums"
            />

            <button
              type="button"
              onClick={() => stepScore(scoreBInput, 1, setScoreBInput)}
              aria-label={`${t.match.teamB} +1`}
              className="border-border-subtle bg-surface-card text-ink-primary hover:bg-surface-subtle dark:border-dark-border dark:bg-dark-card dark:text-dark-ink dark:hover:bg-dark-border inline-flex min-h-[44px] min-w-[44px] items-center justify-center rounded-md border transition-colors duration-150"
            >
              <Plus className="h-4 w-4" aria-hidden="true" />
            </button>
          </div>
        </div>
      </div>

      <div className="flex flex-col gap-2">
        <button
          type="submit"
          disabled={!isValid}
          className="bg-primary text-secondary text-label-lg hover:bg-primary/90 dark:bg-secondary dark:text-dark-bg dark:hover:bg-secondary/90 min-h-[48px] w-full rounded-md px-4 font-bold transition-colors duration-150 disabled:cursor-not-allowed disabled:opacity-50"
        >
          {t.match.scoreSave}
        </button>

        <div className="grid grid-cols-2 gap-2">
          <button
            type="button"
            onClick={handleClear}
            className="text-danger text-label-md inline-flex min-h-[44px] items-center justify-center gap-1.5 rounded-md border border-red-200 bg-red-50 px-3 font-semibold transition-colors duration-150 hover:bg-red-100 dark:border-rose-800 dark:bg-rose-950/60 dark:text-rose-300 dark:hover:bg-rose-900/60"
          >
            <Trash2 className="h-4 w-4" aria-hidden="true" />
            <span>{t.match.clearScore}</span>
          </button>

          <button
            type="button"
            onClick={onClose}
            className="bg-surface-subtle text-ink-primary text-label-md hover:bg-border-subtle/60 dark:bg-dark-surface-elevated dark:text-dark-ink dark:hover:bg-dark-border inline-flex min-h-[44px] items-center justify-center rounded-md px-3 font-semibold transition-colors duration-150"
          >
            {t.match.scoreCancel}
          </button>
        </div>
      </div>
    </form>
  );
}

export function HistoryScoreModal({
  open,
  roundIndex,
  match,
  playerById,
  t,
  onSave,
  onClear,
  onClose,
}: HistoryScoreModalProps) {
  const formatTeam = (ids: readonly string[]) =>
    ids.map((id) => playerById.get(id)?.name ?? id).join(' / ');

  return (
    <Dialog.Root
      open={open && match !== null && roundIndex !== null}
      onOpenChange={(nextOpen) => {
        if (!nextOpen) {
          onClose();
        }
      }}
    >
      <Dialog.Portal>
        <Dialog.Overlay className="bg-dark-bg/70 fixed inset-0 z-50 backdrop-blur-[2px]" />
        <Dialog.Content className="border-border-subtle bg-surface-card dark:border-dark-border dark:bg-dark-card fixed top-1/2 left-1/2 z-50 max-h-[calc(100dvh-2rem)] w-[calc(100%-2rem)] max-w-[440px] -translate-x-1/2 -translate-y-1/2 overflow-y-auto rounded-xl border p-5 shadow-lg focus:outline-none">
          {match !== null && roundIndex !== null && (
            <ScoreModalForm
              key={`${roundIndex}-${match.matchId}`}
              roundIndex={roundIndex}
              match={match}
              teamANames={formatTeam(match.teamA.playerIds)}
              teamBNames={formatTeam(match.teamB.playerIds)}
              t={t}
              onSave={onSave}
              onClear={onClear}
              onClose={onClose}
            />
          )}
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}
