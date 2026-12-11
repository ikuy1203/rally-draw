import { useMemo } from 'react';
import { RotateCcw, Users } from 'lucide-react';
import { calculatePlayerStats, MAX_PLAYERS, type PlayerStats } from '@/domain';
import { getTranslations, useSessionStore } from '@/state';
import { AddPlayerBar } from './AddPlayerBar';
import { PlayerRow } from './PlayerRow';

export function PlayersPage() {
  const locale = useSessionStore((state) => state.locale);
  const players = useSessionStore((state) => state.players);
  const rounds = useSessionStore((state) => state.rounds);
  const addPlayer = useSessionStore((state) => state.addPlayer);
  const updatePlayer = useSessionStore((state) => state.updatePlayer);
  const removePlayer = useSessionStore((state) => state.removePlayer);
  const togglePlayerActive = useSessionStore(
    (state) => state.togglePlayerActive,
  );
  const resetPlayerNames = useSessionStore((state) => state.resetPlayerNames);

  const t = getTranslations(locale);
  const activeCount = players.filter((player) => player.active).length;

  const statsByPlayerId = useMemo(() => {
    const stats = calculatePlayerStats(players, rounds);

    return new Map<string, PlayerStats>(
      stats.map((entry) => [entry.playerId, entry]),
    );
  }, [players, rounds]);

  return (
    <div className="flex flex-col gap-4">
      <section className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-2.5">
          <h1 className="text-ink-primary dark:text-dark-ink text-[22px] font-bold tracking-tight">
            {t.players.title}
          </h1>
          <span className="border-border-subtle bg-surface-subtle text-ink-primary dark:border-dark-border dark:bg-dark-surface-elevated dark:text-dark-ink inline-flex min-h-[28px] items-center gap-1.5 rounded-full border px-3 font-mono text-xs font-bold tabular-nums">
            <Users className="h-3.5 w-3.5" aria-hidden="true" />
            <span>{t.players.formatSummary(activeCount, players.length)}</span>
          </span>
        </div>

        <button
          type="button"
          onClick={resetPlayerNames}
          disabled={players.length === 0}
          className="border-border-subtle bg-surface-card text-ink-primary hover:bg-surface-subtle dark:border-dark-border dark:bg-dark-card dark:text-dark-ink dark:hover:bg-dark-surface-elevated inline-flex min-h-[44px] items-center gap-1.5 rounded-xl border px-3.5 text-sm font-semibold transition-colors duration-150 disabled:cursor-not-allowed disabled:opacity-50"
        >
          <RotateCcw className="h-4 w-4" aria-hidden="true" />
          <span>{t.players.resetNamesButton}</span>
        </button>
      </section>

      <AddPlayerBar
        playerCount={players.length}
        maxPlayers={MAX_PLAYERS}
        t={t}
        onAddPlayer={addPlayer}
      />

      <section aria-label={t.players.title} className="flex flex-col gap-2.5">
        {players.map((player) => (
          <PlayerRow
            key={player.id}
            player={player}
            stats={statsByPlayerId.get(player.id)}
            t={t}
            onUpdatePlayer={updatePlayer}
            onToggleActive={togglePlayerActive}
            onRemovePlayer={removePlayer}
          />
        ))}
      </section>
    </div>
  );
}
