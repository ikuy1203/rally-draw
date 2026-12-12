import { useMemo, useState } from 'react';
import { Link } from 'react-router';
import { AlertCircle, Settings, Users, X } from 'lucide-react';
import {
  calculatePlayerStats,
  clampRound,
  type CourtMatch,
  getExpectedMaxConsecutiveSitOuts,
  type Player,
  type Round,
} from '@/domain';
import { cn } from '@/shared/lib/cn';
import { getTranslations, useSessionStore } from '@/state';
import { CourtCard } from './CourtCard';
import { RoundStrip } from './RoundStrip';
import { RoundTimerBar } from './RoundTimerBar';
import { ScoreEntryModal } from './ScoreEntryModal';
import { WaitingQueueCard } from './WaitingQueueCard';

function computeConsecutiveRestMap(
  rounds: readonly Round[],
  currentRoundIndex: number,
): Map<string, number> {
  const streakMap = new Map<string, number>();
  const currentRound = rounds[currentRoundIndex];

  if (!currentRound) {
    return streakMap;
  }

  for (const playerId of currentRound.restingPlayerIds) {
    let streak = 0;

    for (let r = currentRoundIndex; r >= 0; r -= 1) {
      const round = rounds[r];

      if (!round || !round.restingPlayerIds.includes(playerId)) {
        break;
      }

      streak += 1;
    }

    streakMap.set(playerId, streak);
  }

  return streakMap;
}

export function MatchPage() {
  const locale = useSessionStore((s) => s.locale);
  const players = useSessionStore((s) => s.players);
  const config = useSessionStore((s) => s.config);
  const rounds = useSessionStore((s) => s.rounds);
  const currentRoundIndex = useSessionStore((s) => s.currentRoundIndex);
  const highlightedPlayerId = useSessionStore((s) => s.highlightedPlayerId);

  const setRound = useSessionStore((s) => s.setRound);
  const nextRound = useSessionStore((s) => s.nextRound);
  const prevRound = useSessionStore((s) => s.prevRound);
  const extendRounds = useSessionStore((s) => s.extendRounds);
  const reshuffle = useSessionStore((s) => s.reshuffle);
  const recordMatchScore = useSessionStore((s) => s.recordMatchScore);
  const clearMatchScore = useSessionStore((s) => s.clearMatchScore);
  const setHighlightedPlayer = useSessionStore((s) => s.setHighlightedPlayer);

  const [editingMatchId, setEditingMatchId] = useState<string | null>(null);

  const t = getTranslations(locale);

  const safeRoundIndex = clampRound(currentRoundIndex, rounds.length);
  const currentRound = rounds[safeRoundIndex];

  const isInsufficientOrEmpty =
    rounds.length === 0 ||
    currentRound === undefined ||
    currentRound.matches.length === 0;

  const playerById = useMemo(() => {
    const map = new Map<string, Player>();

    for (const player of players) {
      map.set(player.id, player);
    }

    return map;
  }, [players]);

  const gamesCountByPlayerId = useMemo(() => {
    const roundsUpToCurrent = rounds.slice(0, safeRoundIndex + 1);
    const stats = calculatePlayerStats(players, roundsUpToCurrent);
    const map = new Map<string, number>();

    for (const stat of stats) {
      map.set(stat.playerId, stat.gamesScheduled);
    }

    return map;
  }, [players, rounds, safeRoundIndex]);

  const consecutiveRestByPlayerId = useMemo(
    () => computeConsecutiveRestMap(rounds, safeRoundIndex),
    [rounds, safeRoundIndex],
  );

  const allowedConsecutiveRests = useMemo(() => {
    if (currentRound === undefined) {
      return 0;
    }

    let playingCount = 0;

    for (const match of currentRound.matches) {
      playingCount +=
        match.teamA.playerIds.length + match.teamB.playerIds.length;
    }

    return getExpectedMaxConsecutiveSitOuts(
      playingCount + currentRound.restingPlayerIds.length,
      currentRound.matches.length,
      config.mode,
    );
  }, [currentRound, config.mode]);

  const highlightedPlayer =
    highlightedPlayerId !== null
      ? playerById.get(highlightedPlayerId)
      : undefined;

  const editingMatch: CourtMatch | null = useMemo(() => {
    if (editingMatchId === null || currentRound === undefined) {
      return null;
    }

    return (
      currentRound.matches.find((match) => match.matchId === editingMatchId) ??
      null
    );
  }, [currentRound, editingMatchId]);

  const handleToggleHighlight = (playerId: string) => {
    setHighlightedPlayer(highlightedPlayerId === playerId ? null : playerId);
  };

  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h1 className="text-headline-lg text-ink-primary dark:text-dark-ink font-bold tracking-tight">
          {t.match.title}
        </h1>

        {!isInsufficientOrEmpty ? (
          highlightedPlayer !== undefined ? (
            <button
              type="button"
              onClick={() => setHighlightedPlayer(null)}
              className="border-primary bg-primary text-secondary text-mono-badge hover:bg-primary/90 dark:border-secondary dark:bg-secondary dark:text-dark-bg dark:hover:bg-secondary/90 inline-flex min-h-[44px] items-center gap-1.5 rounded-full border px-3.5 py-1.5 font-bold transition-colors duration-150 motion-reduce:transition-none"
            >
              <span>
                {highlightedPlayer.name} · {t.match.clearHighlight}
              </span>
              <X className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
            </button>
          ) : (
            <p className="text-body-sm text-ink-secondary dark:text-dark-ink-muted">
              {t.match.tapToHighlightHint}
            </p>
          )
        ) : null}
      </div>

      {isInsufficientOrEmpty ? (
        <section
          aria-labelledby="match-empty-title"
          className="border-border-subtle bg-surface-card dark:border-dark-border dark:bg-dark-card flex flex-col items-center gap-4 rounded-lg border p-6 text-center"
        >
          <span
            className="bg-resting-bg text-resting-ink dark:bg-dark-surface-elevated inline-flex h-12 w-12 items-center justify-center rounded-full dark:text-amber-200"
            aria-hidden="true"
          >
            <AlertCircle className="h-6 w-6" />
          </span>

          <div className="flex max-w-sm flex-col gap-1.5">
            <h2
              id="match-empty-title"
              className="text-headline-md text-ink-primary dark:text-dark-ink font-bold"
            >
              {t.match.emptyTitle}
            </h2>
            <p className="text-body-md text-ink-secondary dark:text-dark-ink-muted">
              {t.match.emptyDescription}
            </p>
          </div>

          <div className="flex flex-wrap items-center justify-center gap-3">
            <Link
              to="/settings"
              className="bg-primary text-secondary text-body-md hover:bg-primary/90 dark:bg-secondary dark:text-dark-bg dark:hover:bg-secondary/90 inline-flex min-h-[44px] items-center gap-2 rounded-md px-4 py-2.5 font-bold transition-colors duration-150 motion-reduce:transition-none"
            >
              <Settings className="h-4 w-4 shrink-0" aria-hidden="true" />
              <span>{t.match.goToSetupCta}</span>
            </Link>

            <Link
              to="/players"
              className="border-border-subtle bg-surface-subtle text-ink-primary text-body-md hover:bg-border-subtle/60 dark:border-dark-border dark:bg-dark-surface-elevated dark:text-dark-ink dark:hover:bg-dark-border inline-flex min-h-[44px] items-center gap-2 rounded-md border px-4 py-2.5 font-semibold transition-colors duration-150 motion-reduce:transition-none"
            >
              <Users className="h-4 w-4 shrink-0" aria-hidden="true" />
              <span>{t.match.goToPlayersCta}</span>
            </Link>
          </div>
        </section>
      ) : (
        <>
          <RoundStrip
            rounds={rounds}
            currentRoundIndex={safeRoundIndex}
            onSelectRound={setRound}
            onPrevRound={prevRound}
            onNextRound={nextRound}
            onExtendRounds={() => extendRounds(5)}
            onReshuffle={reshuffle}
            t={t.match}
          />

          <div
            id="round-tabpanel"
            role="tabpanel"
            aria-labelledby={`round-tab-${safeRoundIndex}`}
            className="flex flex-col gap-4"
          >
            <RoundTimerBar t={t.match} />

            <section
              aria-label={t.match.title}
              className={cn(
                'grid gap-4',
                currentRound.matches.length > 1
                  ? 'grid-cols-1 md:grid-cols-2'
                  : 'grid-cols-1',
              )}
            >
              {currentRound.matches.map((match) => (
                <CourtCard
                  key={match.matchId}
                  match={match}
                  mode={config.mode}
                  playerById={playerById}
                  gamesCountByPlayerId={gamesCountByPlayerId}
                  highlightedPlayerId={highlightedPlayerId}
                  onToggleHighlight={handleToggleHighlight}
                  onOpenScoreModal={(target) =>
                    setEditingMatchId(target.matchId)
                  }
                  t={t.match}
                />
              ))}
            </section>

            <WaitingQueueCard
              restingPlayerIds={currentRound.restingPlayerIds}
              players={players}
              playerById={playerById}
              consecutiveRestByPlayerId={consecutiveRestByPlayerId}
              gamesCountByPlayerId={gamesCountByPlayerId}
              allowedConsecutiveRests={allowedConsecutiveRests}
              highlightedPlayerId={highlightedPlayerId}
              onToggleHighlight={handleToggleHighlight}
              t={t.match}
            />
          </div>

          <ScoreEntryModal
            match={editingMatch}
            roundIndex={safeRoundIndex}
            playerById={playerById}
            onSave={recordMatchScore}
            onClear={clearMatchScore}
            onClose={() => setEditingMatchId(null)}
            t={t.match}
          />
        </>
      )}
    </div>
  );
}
