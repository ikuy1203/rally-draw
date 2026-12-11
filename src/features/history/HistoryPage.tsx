import { useMemo, useState } from 'react';
import { calculatePlayerStats, evaluateFairness } from '@/domain';
import { getTranslations, useSessionStore } from '@/state';
import {
  type CompletedMatchEntry,
  CompletedMatchesList,
} from './CompletedMatchesList';
import { FairnessSummaryCard } from './FairnessSummaryCard';
import { HistoryScoreModal } from './HistoryScoreModal';
import { StandingsTable } from './StandingsTable';

interface EditingTarget {
  readonly roundIndex: number;
  readonly matchId: string;
}

export function HistoryPage() {
  const locale = useSessionStore((state) => state.locale);
  const players = useSessionStore((state) => state.players);
  const rounds = useSessionStore((state) => state.rounds);
  const config = useSessionStore((state) => state.config);
  const recordMatchScore = useSessionStore((state) => state.recordMatchScore);
  const clearMatchScore = useSessionStore((state) => state.clearMatchScore);

  const [editingTarget, setEditingTarget] = useState<EditingTarget | null>(
    null,
  );

  const t = getTranslations(locale);

  const playerStats = useMemo(
    () => calculatePlayerStats(players, rounds),
    [players, rounds],
  );

  const fairness = useMemo(
    () => evaluateFairness(players, rounds, config.mode),
    [players, rounds, config.mode],
  );

  const playerById = useMemo(
    () => new Map(players.map((player) => [player.id, player])),
    [players],
  );

  const completedMatches = useMemo<CompletedMatchEntry[]>(() => {
    const entries: CompletedMatchEntry[] = [];

    for (const round of rounds) {
      for (const match of round.matches) {
        if (match.score !== undefined) {
          entries.push({
            roundIndex: round.roundIndex,
            match,
          });
        }
      }
    }

    return entries;
  }, [rounds]);

  const activeEditingMatch = useMemo(() => {
    if (editingTarget === null) {
      return null;
    }

    const round = rounds[editingTarget.roundIndex];

    if (!round) {
      return null;
    }

    return (
      round.matches.find((match) => match.matchId === editingTarget.matchId) ??
      null
    );
  }, [editingTarget, rounds]);

  return (
    <div className="flex flex-col gap-5">
      <header className="flex items-center justify-between gap-3">
        <h1 className="text-headline-lg text-ink-primary dark:text-dark-ink font-bold tracking-tight">
          {t.history.title}
        </h1>
        <span className="text-mono-badge bg-surface-subtle text-ink-secondary dark:bg-dark-surface-elevated dark:text-dark-ink-muted rounded-full px-3 py-1 font-mono font-bold tabular-nums">
          {t.history.formatCompletedCount(completedMatches.length)}
        </span>
      </header>

      <StandingsTable
        players={players}
        playerStats={playerStats}
        roundsCount={rounds.length}
        t={t}
      />

      <CompletedMatchesList
        completedMatches={completedMatches}
        playerById={playerById}
        t={t}
        onEditMatch={(roundIndex, matchId) =>
          setEditingTarget({ roundIndex, matchId })
        }
      />

      <FairnessSummaryCard
        fairness={fairness}
        players={players}
        playerStats={playerStats}
        roundsCount={rounds.length}
        mode={config.mode}
        t={t}
      />

      <HistoryScoreModal
        open={activeEditingMatch !== null}
        roundIndex={editingTarget?.roundIndex ?? null}
        match={activeEditingMatch}
        playerById={playerById}
        t={t}
        onSave={recordMatchScore}
        onClear={clearMatchScore}
        onClose={() => setEditingTarget(null)}
      />
    </div>
  );
}
