import {
  type FormEvent,
  type RefObject,
  useLayoutEffect,
  useRef,
  useState,
} from 'react';
import * as Dialog from '@radix-ui/react-dialog';
import { Minus, Plus, Trash2, X } from 'lucide-react';
import { type CourtMatch, MAX_SCORE_VALUE, type Player } from '@/domain';
import { cn } from '@/shared/lib/cn';
import { formatCourtName } from '@/state';

export interface ScoreEntryModalProps {
  readonly open: boolean;
  readonly match: CourtMatch | null;
  readonly roundIndex: number | null;
  readonly playerById: ReadonlyMap<string, Player>;
  readonly returnFocusRef?: RefObject<HTMLElement | null>;
  readonly onSave: (
    roundIndex: number,
    matchId: string,
    teamAScore: number,
    teamBScore: number,
  ) => void;
  readonly onClear: (roundIndex: number, matchId: string) => void;
  readonly onClose: () => void;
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
}

const SCORE_PRESETS = [15, 21] as const;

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
  return playerIds
    .map((id) => {
      const player = playerById.get(id);

      return player ? player.name : id;
    })
    .join(' / ');
}

function ScoreEntryForm({
  match,
  roundIndex,
  playerById,
  onSave,
  onClear,
  onClose,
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

  const courtTitle = formatCourtName(match.courtId);
  const teamANames = formatTeamNames(match.teamA.playerIds, playerById);
  const teamBNames = formatTeamNames(match.teamB.playerIds, playerById);

  const adjustScore = (
    setter: (next: string) => void,
    currentText: string,
    delta: number,
  ): void => {
    const current = parseScoreInput(currentText) ?? 0;
    const next = Math.min(MAX_SCORE_VALUE, Math.max(0, current + delta));
    setter(String(next));
  };

  const handleSubmit = (event: FormEvent<HTMLFormElement>): void => {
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
        <div className="flex min-w-0 flex-1 flex-col gap-1">
          <Dialog.Title className="text-ink-primary text-base font-bold tracking-tight">
            {courtTitle} スコア入力
          </Dialog.Title>
          <Dialog.Description className="text-ink-secondary text-xs leading-relaxed [overflow-wrap:anywhere] break-words">
            第{roundIndex + 1}試合 · {teamANames} VS {teamBNames}
          </Dialog.Description>
        </div>

        <Dialog.Close asChild>
          <button
            type="button"
            aria-label="閉じる"
            className="transition-fast bg-surface-subtle text-ink-primary hover:bg-border-subtle/60 focus-visible:outline-primary inline-flex min-h-[44px] min-w-[44px] shrink-0 items-center justify-center rounded-full focus-visible:outline-2 focus-visible:outline-offset-2"
          >
            <X className="h-5 w-5" aria-hidden="true" />
          </button>
        </Dialog.Close>
      </div>

      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
        <div className="border-border-subtle bg-surface flex min-w-0 flex-col items-center gap-2.5 rounded-2xl border p-3.5">
          <div className="w-full min-w-0 text-center">
            <label
              htmlFor="score-input-team-a"
              className="text-ink-secondary block text-xs font-semibold"
            >
              上段
            </label>
            <div className="text-ink-primary mt-0.5 text-sm font-bold [overflow-wrap:anywhere] break-words">
              {teamANames}
            </div>
          </div>

          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => adjustScore(setScoreAInput, scoreAInput, -1)}
              aria-label="上段 -1"
              className="transition-fast border-border-subtle bg-surface-card text-ink-primary hover:bg-surface-subtle focus-visible:outline-primary inline-flex min-h-[44px] min-w-[44px] items-center justify-center rounded-xl border focus-visible:outline-2 focus-visible:outline-offset-2"
            >
              <Minus className="h-4 w-4" aria-hidden="true" />
            </button>

            <input
              id="score-input-team-a"
              type="number"
              inputMode="numeric"
              min={0}
              max={MAX_SCORE_VALUE}
              value={scoreAInput}
              onChange={(event) => setScoreAInput(event.target.value)}
              className="border-border-subtle bg-surface-card text-ink-primary text-mono-score focus:border-primary min-h-[44px] w-20 rounded-xl border py-2 text-center font-mono font-bold tabular-nums focus:outline-none"
            />

            <button
              type="button"
              onClick={() => adjustScore(setScoreAInput, scoreAInput, 1)}
              aria-label="上段 +1"
              className="transition-fast border-border-subtle bg-surface-card text-ink-primary hover:bg-surface-subtle focus-visible:outline-primary inline-flex min-h-[44px] min-w-[44px] items-center justify-center rounded-xl border focus-visible:outline-2 focus-visible:outline-offset-2"
            >
              <Plus className="h-4 w-4" aria-hidden="true" />
            </button>
          </div>

          <div className="flex items-center gap-2">
            {SCORE_PRESETS.map((preset) => (
              <button
                key={preset}
                type="button"
                onClick={() => setScoreAInput(String(preset))}
                aria-label={`上段 ${preset}`}
                className={cn(
                  'transition-fast focus-visible:outline-primary inline-flex min-h-[44px] min-w-[44px] items-center justify-center rounded-full border px-3.5 font-mono text-xs font-bold tabular-nums focus-visible:outline-2 focus-visible:outline-offset-2',
                  parsedA === preset
                    ? 'border-primary bg-primary text-white'
                    : 'border-border-subtle bg-surface-card text-ink-primary hover:bg-surface-subtle',
                )}
              >
                {preset}
              </button>
            ))}
          </div>
        </div>

        <div className="border-border-subtle bg-surface flex min-w-0 flex-col items-center gap-2.5 rounded-2xl border p-3.5">
          <div className="w-full min-w-0 text-center">
            <label
              htmlFor="score-input-team-b"
              className="text-ink-secondary block text-xs font-semibold"
            >
              下段
            </label>
            <div className="text-ink-primary mt-0.5 text-sm font-bold [overflow-wrap:anywhere] break-words">
              {teamBNames}
            </div>
          </div>

          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => adjustScore(setScoreBInput, scoreBInput, -1)}
              aria-label="下段 -1"
              className="transition-fast border-border-subtle bg-surface-card text-ink-primary hover:bg-surface-subtle focus-visible:outline-primary inline-flex min-h-[44px] min-w-[44px] items-center justify-center rounded-xl border focus-visible:outline-2 focus-visible:outline-offset-2"
            >
              <Minus className="h-4 w-4" aria-hidden="true" />
            </button>

            <input
              id="score-input-team-b"
              type="number"
              inputMode="numeric"
              min={0}
              max={MAX_SCORE_VALUE}
              value={scoreBInput}
              onChange={(event) => setScoreBInput(event.target.value)}
              className="border-border-subtle bg-surface-card text-ink-primary text-mono-score focus:border-primary min-h-[44px] w-20 rounded-xl border py-2 text-center font-mono font-bold tabular-nums focus:outline-none"
            />

            <button
              type="button"
              onClick={() => adjustScore(setScoreBInput, scoreBInput, 1)}
              aria-label="下段 +1"
              className="transition-fast border-border-subtle bg-surface-card text-ink-primary hover:bg-surface-subtle focus-visible:outline-primary inline-flex min-h-[44px] min-w-[44px] items-center justify-center rounded-xl border focus-visible:outline-2 focus-visible:outline-offset-2"
            >
              <Plus className="h-4 w-4" aria-hidden="true" />
            </button>
          </div>

          <div className="flex items-center gap-2">
            {SCORE_PRESETS.map((preset) => (
              <button
                key={preset}
                type="button"
                onClick={() => setScoreBInput(String(preset))}
                aria-label={`下段 ${preset}`}
                className={cn(
                  'transition-fast focus-visible:outline-primary inline-flex min-h-[44px] min-w-[44px] items-center justify-center rounded-full border px-3.5 font-mono text-xs font-bold tabular-nums focus-visible:outline-2 focus-visible:outline-offset-2',
                  parsedB === preset
                    ? 'border-primary bg-primary text-white'
                    : 'border-border-subtle bg-surface-card text-ink-primary hover:bg-surface-subtle',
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
            className="transition-fast bg-danger focus-visible:outline-danger mr-auto inline-flex min-h-[44px] items-center gap-1.5 rounded-xl px-3.5 py-2 text-xs font-bold text-white hover:opacity-95 focus-visible:outline-2 focus-visible:outline-offset-2"
          >
            <Trash2 className="h-4 w-4 shrink-0" aria-hidden="true" />
            <span>スコア削除</span>
          </button>
        ) : null}

        <Dialog.Close asChild>
          <button
            type="button"
            className="transition-fast border-border-subtle bg-surface-subtle text-ink-primary hover:bg-border-subtle/50 focus-visible:outline-primary inline-flex min-h-[44px] items-center rounded-xl border px-4 py-2 text-sm font-semibold focus-visible:outline-2 focus-visible:outline-offset-2"
          >
            キャンセル
          </button>
        </Dialog.Close>

        <button
          type="submit"
          disabled={!canSave}
          className="transition-fast bg-primary focus-visible:outline-primary inline-flex min-h-[44px] items-center rounded-xl px-5 py-2 text-sm font-bold text-white hover:opacity-95 focus-visible:outline-2 focus-visible:outline-offset-2 disabled:cursor-not-allowed disabled:opacity-45"
        >
          保存
        </button>
      </div>
    </form>
  );
}

export function ScoreEntryModal({
  open,
  match,
  roundIndex,
  playerById,
  returnFocusRef,
  onSave,
  onClear,
  onClose,
}: ScoreEntryModalProps) {
  const isOpen = open && match !== null && roundIndex !== null;
  const capturedOpenerRef = useRef<HTMLElement | null>(null);

  useLayoutEffect(() => {
    if (!isOpen) {
      return;
    }

    const active = document.activeElement;

    capturedOpenerRef.current =
      active instanceof HTMLElement && active !== document.body ? active : null;
  }, [isOpen]);

  return (
    <Dialog.Root
      open={isOpen}
      onOpenChange={(nextOpen) => {
        if (!nextOpen) {
          onClose();
        }
      }}
    >
      <Dialog.Portal>
        <Dialog.Overlay className="bg-ink-primary/40 fixed inset-0 z-50 backdrop-blur-[2px]" />
        <Dialog.Content
          onCloseAutoFocus={(event) => {
            event.preventDefault();
            const captured = capturedOpenerRef.current;
            capturedOpenerRef.current = null;
            const fallback = returnFocusRef?.current ?? null;
            const target =
              captured && captured.isConnected ? captured : fallback;

            if (target && target.isConnected) {
              target.focus();
            }
          }}
          className="border-border-subtle bg-surface-card text-ink-primary fixed top-1/2 left-1/2 z-50 max-h-[calc(100dvh-2rem)] w-[calc(100%-2rem)] max-w-md -translate-x-1/2 -translate-y-1/2 overflow-y-auto rounded-2xl border p-5 shadow-2xl focus:outline-none"
        >
          {match !== null && roundIndex !== null ? (
            <ScoreEntryForm
              key={`${roundIndex}-${match.matchId}-${match.score?.updatedAt ?? 'new'}`}
              match={match}
              roundIndex={roundIndex}
              playerById={playerById}
              onSave={onSave}
              onClear={onClear}
              onClose={onClose}
            />
          ) : null}
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}
