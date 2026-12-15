import { useEffect, useMemo, useRef, useState } from 'react';
import { Link, useNavigate } from 'react-router';
import {
  AlertCircle,
  Check,
  MoreHorizontal,
  Settings,
  Users,
  X,
} from 'lucide-react';
import {
  clampRound,
  type CourtMatch,
  getEffectiveCourts,
  getExpectedMaxConsecutiveSitOuts,
  type MatchMode,
  type Player,
  type Round,
} from '@/domain';
import { AnalyticsSheet, type AnalyticsTab } from '@/features/analytics';
import { RosterSheet } from '@/features/roster';
import { cn } from '@/shared/lib/cn';
import { ScoreEntryModal, ShareSessionDialog } from '@/shared/ui';
import {
  formatPlayerLabel,
  getLockedRoundsCount,
  isDefaultPlayerLabel,
  resolvePlayerById,
  useSessionStore,
} from '@/state';
import { CourtCard } from './CourtCard';
import { MatchMenuSheet } from './MatchMenuSheet';
import { RoundStrip } from './RoundStrip';
import { RoundTimerBar } from './RoundTimerBar';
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

function computeGamesCountMap(
  rounds: readonly Round[],
  currentRoundIndex: number,
): Map<string, number> {
  const counts = new Map<string, number>();
  const limit = Math.min(currentRoundIndex + 1, rounds.length);

  for (let r = 0; r < limit; r += 1) {
    const round = rounds[r];

    if (!round) {
      continue;
    }

    for (const match of round.matches) {
      for (const playerId of match.teamA.playerIds) {
        counts.set(playerId, (counts.get(playerId) ?? 0) + 1);
      }

      for (const playerId of match.teamB.playerIds) {
        counts.set(playerId, (counts.get(playerId) ?? 0) + 1);
      }
    }
  }

  return counts;
}

function buildPlayerByIdMap(players: readonly Player[]): Map<string, Player> {
  const map = new Map<string, Player>();

  for (const player of players) {
    map.set(player.id, player);
  }

  return map;
}

function computeAllowedConsecutiveRests(
  currentRound: Round | undefined,
  mode: MatchMode,
): number {
  if (currentRound === undefined) {
    return 0;
  }

  let playingCount = 0;

  for (const match of currentRound.matches) {
    playingCount += match.teamA.playerIds.length + match.teamB.playerIds.length;
  }

  return getExpectedMaxConsecutiveSitOuts(
    playingCount + currentRound.restingPlayerIds.length,
    currentRound.matches.length,
    mode,
  );
}

function findActiveEditingMatch(
  currentRound: Round | undefined,
  editingMatch: {
    readonly roundIndex: number;
    readonly matchId: string;
  } | null,
  safeRoundIndex: number,
): CourtMatch | null {
  if (
    editingMatch === null ||
    editingMatch.roundIndex !== safeRoundIndex ||
    currentRound === undefined
  ) {
    return null;
  }

  return (
    currentRound.matches.find(
      (match) => match.matchId === editingMatch.matchId,
    ) ?? null
  );
}

export function MatchPage() {
  const navigate = useNavigate();

  const players = useSessionStore((s) => s.players);
  const config = useSessionStore((s) => s.config);
  const rounds = useSessionStore((s) => s.rounds);
  const currentRoundIndex = useSessionStore((s) => s.currentRoundIndex);
  const playedRoundIndices = useSessionStore((s) => s.playedRoundIndices);
  const highlightedPlayerId = useSessionStore((s) => s.highlightedPlayerId);
  const timerEnabled = useSessionStore((s) => s.timerEnabled);

  const setTimerEnabled = useSessionStore((s) => s.setTimerEnabled);
  const setRound = useSessionStore((s) => s.setRound);
  const nextRound = useSessionStore((s) => s.nextRound);
  const prevRound = useSessionStore((s) => s.prevRound);
  const extendRounds = useSessionStore((s) => s.extendRounds);
  const reshuffle = useSessionStore((s) => s.reshuffle);
  const recordMatchScore = useSessionStore((s) => s.recordMatchScore);
  const clearMatchScore = useSessionStore((s) => s.clearMatchScore);
  const resetSession = useSessionStore((s) => s.resetSession);
  const setHighlightedPlayer = useSessionStore((s) => s.setHighlightedPlayer);

  const [editingMatch, setEditingMatch] = useState<{
    readonly roundIndex: number;
    readonly matchId: string;
  } | null>(null);
  const [rosterOpen, setRosterOpen] = useState(false);
  const [menuOpen, setMenuOpen] = useState(false);
  const [analyticsOpen, setAnalyticsOpen] = useState(false);
  const [analyticsTab, setAnalyticsTab] = useState<AnalyticsTab>('fairness');
  const [shareOpen, setShareOpen] = useState(false);
  const [reshuffleToastSeed, setReshuffleToastSeed] = useState<number | null>(
    null,
  );

  useEffect(() => {
    if (reshuffleToastSeed === null) {
      return;
    }

    const timeoutId = window.setTimeout(() => {
      setReshuffleToastSeed(null);
    }, 3000);

    return () => {
      window.clearTimeout(timeoutId);
    };
  }, [reshuffleToastSeed]);

  const activeCount = players.filter((player) => player.active).length;

  const effectiveCourts = getEffectiveCourts(
    config.courtIds,
    activeCount,
    config.mode,
  );

  const lockedRoundsCount = getLockedRoundsCount(rounds, playedRoundIndices);

  const canReshuffle =
    effectiveCourts.length > 0 && lockedRoundsCount < config.targetRounds;

  const safeRoundIndex = clampRound(currentRoundIndex, rounds.length);
  const currentRound = rounds[safeRoundIndex];

  const [prevRoundContext, setPrevRoundContext] = useState<{
    readonly roundIndex: number;
    readonly round: Round | undefined;
  }>({
    roundIndex: safeRoundIndex,
    round: currentRound,
  });

  if (
    prevRoundContext.roundIndex !== safeRoundIndex ||
    prevRoundContext.round !== currentRound
  ) {
    setPrevRoundContext({
      roundIndex: safeRoundIndex,
      round: currentRound,
    });

    if (editingMatch !== null) {
      setEditingMatch(null);
    }
  }

  const isInsufficientOrEmpty =
    rounds.length === 0 ||
    currentRound === undefined ||
    currentRound.matches.length === 0;

  const playerById = useMemo(() => buildPlayerByIdMap(players), [players]);

  const gamesCountByPlayerId = useMemo(
    () => computeGamesCountMap(rounds, safeRoundIndex),
    [rounds, safeRoundIndex],
  );

  const consecutiveRestByPlayerId = useMemo(
    () => computeConsecutiveRestMap(rounds, safeRoundIndex),
    [rounds, safeRoundIndex],
  );

  const allowedConsecutiveRests = computeAllowedConsecutiveRests(
    currentRound,
    config.mode,
  );

  const highlightedPlayer =
    highlightedPlayerId !== null
      ? resolvePlayerById(playerById, highlightedPlayerId)
      : undefined;

  const activeEditingMatch = findActiveEditingMatch(
    currentRound,
    editingMatch,
    safeRoundIndex,
  );

  const handleToggleHighlight = (playerId: string) => {
    setHighlightedPlayer(highlightedPlayerId === playerId ? null : playerId);
  };

  const handleReshuffle = () => {
    if (!canReshuffle) {
      return;
    }

    reshuffle();
    setReshuffleToastSeed(useSessionStore.getState().config.seed);
  };

  const showReshuffleToast =
    reshuffleToastSeed !== null && reshuffleToastSeed === config.seed;
  const reshuffleToastMessage = showReshuffleToast
    ? '残り試合を再シャッフルしました'
    : null;
  const rosterTriggerRef = useRef<HTMLButtonElement | null>(null);
  const menuTriggerRef = useRef<HTMLButtonElement | null>(null);

  return (
    <div className="bg-surface text-ink-primary flex flex-1 flex-col">
      <header className="border-border-subtle bg-surface-card/95 safe-top safe-x sticky top-0 z-30 border-b backdrop-blur-sm">
        <div className="mx-auto flex min-h-[56px] w-full max-w-[520px] items-center justify-between gap-1.5 px-4 sm:gap-2 md:max-w-[920px]">
          <Link
            to="/"
            className="text-ink-secondary hover:text-ink-primary inline-flex min-h-[44px] min-w-[44px] shrink-0 items-center gap-1 rounded-xl pr-1.5 text-xs font-semibold whitespace-nowrap transition-colors duration-150 sm:pr-2 sm:text-sm"
          >
            ← 条件設定
          </Link>

          <span
            data-testid="header-active-summary"
            className="bg-surface-subtle text-ink-secondary inline-flex shrink-0 items-center rounded-full px-2 py-1 font-mono text-[11px] font-bold whitespace-nowrap tabular-nums sm:px-2.5 sm:text-xs"
          >
            {activeCount}名・{effectiveCourts.length}面
          </span>

          <div className="flex shrink-0 items-center gap-1 sm:gap-1.5">
            <button
              ref={rosterTriggerRef}
              type="button"
              onClick={() => setRosterOpen(true)}
              aria-label="メンバー"
              className="bg-surface-subtle text-ink-primary hover:bg-border-subtle/60 inline-flex h-11 min-h-[44px] min-w-[44px] items-center justify-center gap-1.5 rounded-full px-2.5 text-sm font-semibold whitespace-nowrap transition-colors duration-150 min-[360px]:px-3.5"
            >
              <Users
                className="text-ink-secondary h-4 w-4 shrink-0"
                aria-hidden="true"
              />
              <span className="hidden min-[360px]:inline">メンバー</span>
            </button>

            <button
              ref={menuTriggerRef}
              type="button"
              onClick={() => setMenuOpen(true)}
              aria-label="メニュー"
              className="bg-surface-subtle text-ink-primary hover:bg-border-subtle/60 inline-flex h-11 min-h-[44px] w-11 min-w-[44px] shrink-0 items-center justify-center rounded-full transition-colors duration-150"
            >
              <MoreHorizontal className="h-5 w-5" aria-hidden="true" />
            </button>
          </div>
        </div>
      </header>

      <div className="mx-auto flex w-full max-w-[520px] flex-1 flex-col gap-4 pt-4 pr-[calc(1rem+env(safe-area-inset-right))] pb-[calc(2rem+env(safe-area-inset-bottom))] pl-[calc(1rem+env(safe-area-inset-left))] md:max-w-[920px]">
        {!isInsufficientOrEmpty && highlightedPlayer !== undefined ? (
          <div className="flex min-w-0 items-center justify-center">
            <button
              type="button"
              onClick={() => setHighlightedPlayer(null)}
              aria-label={
                isDefaultPlayerLabel(highlightedPlayer)
                  ? `${formatPlayerLabel(highlightedPlayer)} のハイライトを解除（${highlightedPlayer.name}）`
                  : `${formatPlayerLabel(highlightedPlayer)} のハイライトを解除`
              }
              className="border-primary/25 bg-primary-subtle text-primary hover:bg-primary-subtle/80 inline-flex min-h-[44px] max-w-full min-w-0 items-center gap-1.5 rounded-full border px-4 py-1.5 text-xs font-bold tabular-nums transition-colors duration-150"
            >
              <span className="min-w-0 truncate">
                {formatPlayerLabel(highlightedPlayer)} のハイライトを解除
              </span>
              <X className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
            </button>
          </div>
        ) : null}

        {isInsufficientOrEmpty ? (
          <section
            aria-labelledby="match-empty-title"
            className="border-border-subtle bg-surface-card flex flex-col items-center gap-4 rounded-2xl border p-6 text-center"
          >
            <span
              className="bg-resting-bg text-resting-ink inline-flex h-12 w-12 items-center justify-center rounded-full"
              aria-hidden="true"
            >
              <AlertCircle className="h-6 w-6" />
            </span>

            <div className="flex max-w-sm flex-col gap-1.5">
              <h1
                id="match-empty-title"
                className="text-ink-primary text-base font-bold"
              >
                対戦を組める人数・コートがありません
              </h1>
              <p className="text-ink-secondary text-sm">
                参加中のメンバーを増やすか、条件設定を確認してください。
              </p>
            </div>

            <div className="flex flex-wrap items-center justify-center gap-3">
              <Link
                to="/"
                className="bg-primary text-surface-card hover:bg-primary/90 inline-flex min-h-[44px] min-w-[44px] items-center gap-2 rounded-xl px-4 py-2.5 text-sm font-bold transition-colors duration-150"
              >
                <Settings className="h-4 w-4 shrink-0" aria-hidden="true" />
                <span>条件設定へ</span>
              </Link>

              <button
                type="button"
                onClick={() => setRosterOpen(true)}
                className="border-border-subtle bg-surface-subtle text-ink-primary hover:bg-border-subtle/60 inline-flex min-h-[44px] min-w-[44px] items-center gap-2 rounded-xl border px-4 py-2.5 text-sm font-semibold transition-colors duration-150"
              >
                <Users className="h-4 w-4 shrink-0" aria-hidden="true" />
                <span>メンバー調整</span>
              </button>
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
            />

            {timerEnabled ? (
              <RoundTimerBar returnFocusRef={menuTriggerRef} />
            ) : null}

            <section
              aria-label="コート対戦表"
              className={cn(
                'grid gap-3.5',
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
                  balanceTiers={config.balanceTiers}
                  playerById={playerById}
                  gamesCountByPlayerId={gamesCountByPlayerId}
                  highlightedPlayerId={highlightedPlayerId}
                  onToggleHighlight={handleToggleHighlight}
                  onOpenScoreModal={(target) =>
                    setEditingMatch({
                      roundIndex: safeRoundIndex,
                      matchId: target.matchId,
                    })
                  }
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
              balanceTiers={config.balanceTiers}
              highlightedPlayerId={highlightedPlayerId}
              onToggleHighlight={handleToggleHighlight}
              onOpenRoster={() => setRosterOpen(true)}
            />
          </>
        )}
      </div>

      <ScoreEntryModal
        open={activeEditingMatch !== null}
        match={activeEditingMatch}
        roundIndex={activeEditingMatch !== null ? safeRoundIndex : null}
        playerById={playerById}
        onSave={recordMatchScore}
        onClear={clearMatchScore}
        onClose={() => setEditingMatch(null)}
      />

      <RosterSheet
        open={rosterOpen}
        onOpenChange={setRosterOpen}
        returnFocusRef={rosterTriggerRef}
      />

      <MatchMenuSheet
        open={menuOpen}
        onOpenChange={setMenuOpen}
        timerEnabled={timerEnabled}
        totalRounds={rounds.length}
        canReshuffle={canReshuffle}
        returnFocusRef={menuTriggerRef}
        onOpenAnalytics={(tab) => {
          setAnalyticsTab(tab);
          setAnalyticsOpen(true);
        }}
        onOpenShare={() => setShareOpen(true)}
        onToggleTimer={() => setTimerEnabled(!timerEnabled)}
        onExtendRounds={() => extendRounds(5)}
        onReshuffle={handleReshuffle}
        onNavigateSetup={() => {
          void navigate('/');
        }}
        onResetSession={() => {
          resetSession();
          void navigate('/');
        }}
      />

      <AnalyticsSheet
        open={analyticsOpen}
        onOpenChange={setAnalyticsOpen}
        initialTab={analyticsTab}
        canReshuffle={canReshuffle}
        statusMessage={reshuffleToastMessage}
        returnFocusRef={menuTriggerRef}
        onOpenShare={() => {
          setAnalyticsOpen(false);
          setShareOpen(true);
        }}
        onReshuffle={handleReshuffle}
      />

      <ShareSessionDialog
        open={shareOpen}
        onOpenChange={setShareOpen}
        returnFocusRef={menuTriggerRef}
      />

      <div
        role="status"
        aria-live="polite"
        aria-atomic="true"
        data-testid="reshuffle-toast-region"
        className="pointer-events-none fixed inset-x-0 bottom-[calc(1.5rem+env(safe-area-inset-bottom))] z-40 flex justify-center pr-[calc(1rem+env(safe-area-inset-right))] pl-[calc(1rem+env(safe-area-inset-left))]"
      >
        {reshuffleToastMessage !== null && !analyticsOpen ? (
          <div className="bg-primary text-surface-card flex items-center gap-1.5 rounded-full px-4 py-2.5 text-xs font-bold shadow-lg">
            <Check className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
            <span>{reshuffleToastMessage}</span>
          </div>
        ) : null}
      </div>
    </div>
  );
}
