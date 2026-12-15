import { type KeyboardEvent, type RefObject, useRef, useState } from 'react';
import { Check, QrCode, Shuffle, X } from 'lucide-react';
import {
  calculatePlayerStats,
  type CourtMatch,
  evaluateFairness,
  type Round,
} from '@/domain';
import { cn } from '@/shared/lib/cn';
import { BottomSheet, ScoreEntryModal } from '@/shared/ui';
import { useSessionStore } from '@/state';
import {
  type CompletedMatchEntry,
  CompletedMatchesList,
} from './CompletedMatchesList';
import { FairnessSummaryCard } from './FairnessSummaryCard';
import { StandingsTable } from './StandingsTable';

export type AnalyticsTab = 'fairness' | 'standings';

const ANALYTICS_TABS: readonly AnalyticsTab[] = ['fairness', 'standings'];

export interface AnalyticsSheetProps {
  readonly open: boolean;
  readonly onOpenChange: (open: boolean) => void;
  readonly initialTab?: AnalyticsTab;
  readonly canReshuffle?: boolean;
  readonly statusMessage?: string | null;
  readonly returnFocusRef?: RefObject<HTMLElement | null>;
  readonly onOpenShare?: () => void;
  readonly onReshuffle?: () => void;
}

interface EditingTarget {
  readonly roundIndex: number;
  readonly matchId: string;
}

function collectCompletedMatches(
  rounds: readonly Round[],
): CompletedMatchEntry[] {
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
}

function findEditingMatch(
  rounds: readonly Round[],
  editingTarget: EditingTarget | null,
): CourtMatch | null {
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
}

export function AnalyticsSheet({
  open,
  onOpenChange,
  initialTab,
  canReshuffle,
  statusMessage,
  returnFocusRef,
  onOpenShare,
  onReshuffle,
}: AnalyticsSheetProps) {
  const players = useSessionStore((state) => state.players);
  const rounds = useSessionStore((state) => state.rounds);
  const config = useSessionStore((state) => state.config);
  const recordMatchScore = useSessionStore((state) => state.recordMatchScore);
  const clearMatchScore = useSessionStore((state) => state.clearMatchScore);

  const resolvedInitialTab: AnalyticsTab = initialTab ?? 'fairness';
  const resolvedCanReshuffle = canReshuffle ?? true;
  const resolvedStatusMessage = statusMessage ?? null;
  const [activeTab, setActiveTab] = useState<AnalyticsTab>(resolvedInitialTab);
  const [prevOpen, setPrevOpen] = useState(open);
  const [prevInitialTab, setPrevInitialTab] = useState(initialTab);
  const [editingTarget, setEditingTarget] = useState<EditingTarget | null>(
    null,
  );
  const tabMapRef = useRef<Record<AnalyticsTab, HTMLButtonElement | null>>({
    fairness: null,
    standings: null,
  });
  const standingsTabRef = useRef<HTMLButtonElement | null>(null);

  if (open !== prevOpen || initialTab !== prevInitialTab) {
    setPrevOpen(open);
    setPrevInitialTab(initialTab);

    if (open && (!prevOpen || initialTab !== prevInitialTab)) {
      setActiveTab(resolvedInitialTab);
    }

    if (!open && editingTarget !== null) {
      setEditingTarget(null);
    }
  }

  const handleTabKeyDown = (
    event: KeyboardEvent<HTMLButtonElement>,
    currentIndex: number,
  ) => {
    let nextIndex: number | null = null;

    if (event.key === 'ArrowRight') {
      nextIndex = (currentIndex + 1) % ANALYTICS_TABS.length;
    } else if (event.key === 'ArrowLeft') {
      nextIndex =
        (currentIndex - 1 + ANALYTICS_TABS.length) % ANALYTICS_TABS.length;
    } else if (event.key === 'Home') {
      nextIndex = 0;
    } else if (event.key === 'End') {
      nextIndex = ANALYTICS_TABS.length - 1;
    }

    if (nextIndex === null) {
      return;
    }

    const nextTab = ANALYTICS_TABS[nextIndex];

    if (!nextTab) {
      return;
    }

    event.preventDefault();
    setActiveTab(nextTab);
    tabMapRef.current[nextTab]?.focus();
  };

  const playerStats = calculatePlayerStats(players, rounds);

  const fairness = evaluateFairness(players, rounds, config.mode);

  const playerById = new Map(players.map((player) => [player.id, player]));

  const completedMatches = collectCompletedMatches(rounds);

  const activeEditingMatch = findEditingMatch(rounds, editingTarget);

  const sheetTitle = activeTab === 'fairness' ? '公平性チェック' : '戦績・履歴';

  return (
    <>
      <BottomSheet
        open={open}
        onOpenChange={onOpenChange}
        returnFocusRef={returnFocusRef}
        title={sheetTitle}
        hideHeader
      >
        <div className="flex flex-col gap-4">
          <div className="border-border-subtle flex items-center justify-between gap-2.5 border-b pb-3">
            <div
              role="tablist"
              aria-label="集計メニュー切替"
              className="bg-surface-subtle grid flex-1 grid-cols-2 gap-1 rounded-2xl p-1"
            >
              <button
                ref={(node) => {
                  tabMapRef.current.fairness = node;
                }}
                type="button"
                role="tab"
                id="analytics-tab-fairness"
                aria-selected={activeTab === 'fairness'}
                aria-controls="analytics-panel-fairness"
                tabIndex={activeTab === 'fairness' ? 0 : -1}
                onClick={() => setActiveTab('fairness')}
                onKeyDown={(event) => handleTabKeyDown(event, 0)}
                className={cn(
                  'inline-flex min-h-[44px] items-center justify-center rounded-xl px-2.5 text-xs font-bold whitespace-nowrap transition-colors duration-150 sm:text-sm',
                  activeTab === 'fairness'
                    ? 'bg-primary text-surface-card'
                    : 'text-ink-secondary hover:text-ink-primary bg-transparent',
                )}
              >
                公平性チェック
              </button>

              <button
                ref={(node) => {
                  tabMapRef.current.standings = node;
                  standingsTabRef.current = node;
                }}
                type="button"
                role="tab"
                id="analytics-tab-standings"
                aria-selected={activeTab === 'standings'}
                aria-controls="analytics-panel-standings"
                tabIndex={activeTab === 'standings' ? 0 : -1}
                onClick={() => setActiveTab('standings')}
                onKeyDown={(event) => handleTabKeyDown(event, 1)}
                className={cn(
                  'inline-flex min-h-[44px] items-center justify-center rounded-xl px-2.5 text-xs font-bold whitespace-nowrap transition-colors duration-150 sm:text-sm',
                  activeTab === 'standings'
                    ? 'bg-primary text-surface-card'
                    : 'text-ink-secondary hover:text-ink-primary bg-transparent',
                )}
              >
                戦績・履歴
              </button>
            </div>

            <button
              type="button"
              aria-label="閉じる"
              onClick={() => onOpenChange(false)}
              className="bg-surface-subtle text-ink-primary hover:bg-border-subtle/60 inline-flex min-h-[44px] min-w-[44px] shrink-0 items-center justify-center rounded-full transition-colors duration-150"
            >
              <X className="h-5 w-5" aria-hidden="true" />
            </button>
          </div>

          {activeTab === 'fairness' ? (
            <div
              role="tabpanel"
              id="analytics-panel-fairness"
              aria-labelledby="analytics-tab-fairness"
            >
              <FairnessSummaryCard
                fairness={fairness}
                players={players}
                playerStats={playerStats}
                roundsCount={rounds.length}
                mode={config.mode}
              />
            </div>
          ) : (
            <div
              role="tabpanel"
              id="analytics-panel-standings"
              aria-labelledby="analytics-tab-standings"
              className="flex flex-col gap-4"
            >
              <StandingsTable
                players={players}
                playerStats={playerStats}
                roundsCount={rounds.length}
              />

              <CompletedMatchesList
                completedMatches={completedMatches}
                playerById={playerById}
                onEditMatch={(roundIndex, matchId) =>
                  setEditingTarget({ roundIndex, matchId })
                }
              />
            </div>
          )}

          {onOpenShare || onReshuffle ? (
            <div
              className={cn(
                'border-border-subtle grid gap-2 border-t pt-3',
                onOpenShare && onReshuffle
                  ? 'grid-cols-1 min-[400px]:grid-cols-2'
                  : 'grid-cols-1',
              )}
            >
              {onOpenShare ? (
                <button
                  type="button"
                  onClick={onOpenShare}
                  className="bg-surface-subtle text-ink-primary hover:bg-border-subtle/50 inline-flex min-h-[44px] items-center justify-center gap-1.5 rounded-xl px-3 text-xs font-semibold whitespace-nowrap transition-colors duration-150"
                >
                  <QrCode
                    className="text-ink-secondary h-4 w-4 shrink-0"
                    aria-hidden="true"
                  />
                  <span>QRコードで共有</span>
                </button>
              ) : null}

              {onReshuffle ? (
                <button
                  type="button"
                  disabled={!resolvedCanReshuffle}
                  onClick={onReshuffle}
                  className="bg-primary-subtle text-primary hover:bg-primary-subtle/80 inline-flex min-h-[44px] items-center justify-center gap-1.5 rounded-xl px-3 text-xs font-semibold whitespace-nowrap transition-colors duration-150 disabled:cursor-not-allowed disabled:opacity-45"
                >
                  <Shuffle className="h-4 w-4 shrink-0" aria-hidden="true" />
                  <span>残り試合を再シャッフル</span>
                </button>
              ) : null}
            </div>
          ) : null}
        </div>

        <div
          role="status"
          aria-live="polite"
          aria-atomic="true"
          className="pointer-events-none sticky bottom-14 z-10 flex h-0 items-end justify-center overflow-visible"
        >
          {resolvedStatusMessage ? (
            <div className="bg-primary text-surface-card flex items-center gap-1.5 rounded-full px-4 py-2 text-xs font-bold shadow-lg">
              <Check className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
              <span>{resolvedStatusMessage}</span>
            </div>
          ) : null}
        </div>
      </BottomSheet>

      <ScoreEntryModal
        open={activeEditingMatch !== null}
        roundIndex={editingTarget?.roundIndex ?? null}
        match={activeEditingMatch}
        playerById={playerById}
        returnFocusRef={standingsTabRef}
        onSave={recordMatchScore}
        onClear={clearMatchScore}
        onClose={() => setEditingTarget(null)}
      />
    </>
  );
}
