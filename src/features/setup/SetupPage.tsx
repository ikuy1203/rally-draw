import { useLayoutEffect, useRef, useState } from 'react';
import { Link, useNavigate } from 'react-router';
import { Minus, Plus } from 'lucide-react';
import {
  getEffectiveCourts,
  getMaxPlayableCourts,
  type MatchMode,
  MAX_PLAYERS,
  MIN_PLAYERS_BY_MODE,
} from '@/domain';
import { RosterSheet } from '@/features/roster';
import {
  getLockedRoundsCount,
  hasActiveSessionData,
  MAX_TARGET_ROUNDS,
  useSessionStore,
} from '@/state';
import { CourtCountSelector } from './CourtCountSelector';
import { PlayerCountSection } from './PlayerCountSection';
import { SessionOptionsSection } from './SessionOptionsSection';

const MIN_TARGET_ROUNDS = 1;

export function SetupPage() {
  const navigate = useNavigate();
  const players = useSessionStore((state) => state.players);
  const config = useSessionStore((state) => state.config);
  const rounds = useSessionStore((state) => state.rounds);
  const currentRoundIndex = useSessionStore((state) => state.currentRoundIndex);
  const playedRoundIndices = useSessionStore(
    (state) => state.playedRoundIndices,
  );
  const timerEnabled = useSessionStore((state) => state.timerEnabled);
  const updateSetup = useSessionStore((state) => state.updateSetup);
  const setTimerEnabled = useSessionStore((state) => state.setTimerEnabled);
  const resetSession = useSessionStore((state) => state.resetSession);

  const [pendingModeChange, setPendingModeChange] = useState<MatchMode | null>(
    null,
  );
  const [rosterOpen, setRosterOpen] = useState(false);
  const doublesModeBtnRef = useRef<HTMLButtonElement | null>(null);
  const singlesModeBtnRef = useRef<HTMLButtonElement | null>(null);
  const modeCancelBtnRef = useRef<HTMLButtonElement | null>(null);
  const lastRequestedModeRef = useRef<MatchMode | null>(null);
  const pendingModeFocusRef = useRef<'cancel' | 'mode' | null>(null);

  const activeCount = players.filter((player) => player.active).length;
  const minRequiredPlayers = MIN_PLAYERS_BY_MODE[config.mode];
  const maxPlayableCourts = getMaxPlayableCourts(activeCount, config.mode);
  const effectiveCourts = getEffectiveCourts(
    config.courtIds,
    activeCount,
    config.mode,
  );
  const canStart =
    effectiveCourts.length > 0 && activeCount >= minRequiredPlayers;
  const lockedRoundsCount = getLockedRoundsCount(rounds, playedRoundIndices);
  const minTargetRounds = Math.max(MIN_TARGET_ROUNDS, lockedRoundsCount);
  const isSessionActive = hasActiveSessionData({
    rounds,
    currentRoundIndex,
    playedRoundIndices,
    players,
  });
  const hasRecordedScores = rounds.some((round) =>
    round.matches.some((match) => match.score !== undefined),
  );
  const activePendingModeChange =
    pendingModeChange !== null &&
    pendingModeChange !== config.mode &&
    hasRecordedScores
      ? pendingModeChange
      : null;

  useLayoutEffect(() => {
    if (
      pendingModeFocusRef.current === 'cancel' &&
      activePendingModeChange !== null
    ) {
      pendingModeFocusRef.current = null;
      modeCancelBtnRef.current?.focus();
    } else if (
      pendingModeFocusRef.current === 'mode' &&
      activePendingModeChange === null
    ) {
      pendingModeFocusRef.current = null;
      const targetMode = lastRequestedModeRef.current;
      const targetBtn =
        targetMode === 'singles'
          ? singlesModeBtnRef.current
          : targetMode === 'doubles'
            ? doublesModeBtnRef.current
            : null;
      targetBtn?.focus();
    }
  }, [activePendingModeChange]);

  const handleSelectMode = (targetMode: MatchMode) => {
    if (targetMode === config.mode) {
      pendingModeFocusRef.current = null;
      setPendingModeChange(null);

      return;
    }

    if (!hasRecordedScores) {
      pendingModeFocusRef.current = null;
      setPendingModeChange(null);
      updateSetup({ mode: targetMode });

      return;
    }

    lastRequestedModeRef.current = targetMode;

    if (activePendingModeChange === targetMode) {
      modeCancelBtnRef.current?.focus();

      return;
    }

    pendingModeFocusRef.current = 'cancel';
    setPendingModeChange(targetMode);
  };

  return (
    <div className="mx-auto flex w-full max-w-[520px] flex-1 flex-col justify-between gap-6 pt-[calc(1.25rem+env(safe-area-inset-top))] pr-[calc(1rem+env(safe-area-inset-right))] pb-[calc(1.5rem+env(safe-area-inset-bottom))] pl-[calc(1rem+env(safe-area-inset-left))] [main:not(:first-child)_&]:pt-5">
      <div className="flex flex-col gap-4">
        <header className="flex items-center justify-between gap-2">
          <div className="flex shrink-0 items-center gap-2.5">
            <span
              className="bg-primary-subtle text-primary flex h-9 w-9 shrink-0 items-center justify-center rounded-xl"
              aria-hidden="true"
            >
              <svg
                width="18"
                height="18"
                viewBox="0 0 24 24"
                fill="none"
                stroke="currentColor"
                strokeWidth="2"
                strokeLinecap="round"
                strokeLinejoin="round"
              >
                <path
                  d="M12 18a3 3 0 1 0 0 6 3 3 0 0 0 0-6Z"
                  fill="currentColor"
                  stroke="none"
                />
                <path d="M9.5 16.5 6 4l6 3 6-3-3.5 12.5" />
                <path d="M8 10.5h8" />
              </svg>
            </span>
            <h1 className="text-ink-primary text-xl font-bold tracking-tight whitespace-nowrap">
              Rally Draw
            </h1>
          </div>

          {isSessionActive ? (
            <Link
              to="/match"
              className="bg-primary-subtle text-primary hover:bg-primary-subtle/80 inline-flex min-h-[44px] min-w-[44px] shrink-0 items-center justify-center rounded-xl px-3.5 py-2 text-xs font-bold whitespace-nowrap transition-colors motion-reduce:transition-none"
            >
              対戦表へ戻る →
            </Link>
          ) : (
            <p className="text-ink-secondary max-w-[104px] text-right text-[11px] leading-snug min-[360px]:max-w-none sm:text-xs">
              人数とコートを選んで即作成
            </p>
          )}
        </header>

        <div className="flex flex-col gap-2">
          <div
            role="group"
            aria-label="試合形式"
            className="bg-surface-subtle grid grid-cols-2 gap-1 rounded-xl p-1"
          >
            <button
              ref={doublesModeBtnRef}
              type="button"
              aria-pressed={config.mode === 'doubles'}
              onClick={() => handleSelectMode('doubles')}
              className={
                config.mode === 'doubles'
                  ? 'bg-primary text-surface-card min-h-[44px] min-w-[44px] rounded-lg px-4 py-2 text-sm font-bold transition-colors motion-reduce:transition-none'
                  : 'text-ink-secondary hover:text-ink-primary min-h-[44px] min-w-[44px] rounded-lg px-4 py-2 text-sm font-semibold transition-colors motion-reduce:transition-none'
              }
            >
              ダブルス
            </button>

            <button
              ref={singlesModeBtnRef}
              type="button"
              aria-pressed={config.mode === 'singles'}
              onClick={() => handleSelectMode('singles')}
              className={
                config.mode === 'singles'
                  ? 'bg-primary text-surface-card min-h-[44px] min-w-[44px] rounded-lg px-4 py-2 text-sm font-bold transition-colors motion-reduce:transition-none'
                  : 'text-ink-secondary hover:text-ink-primary min-h-[44px] min-w-[44px] rounded-lg px-4 py-2 text-sm font-semibold transition-colors motion-reduce:transition-none'
              }
            >
              シングルス
            </button>
          </div>

          {activePendingModeChange !== null ? (
            <div
              role="region"
              aria-label="変更して再作成"
              className="border-danger/30 bg-danger/10 flex flex-col gap-3 rounded-xl border p-3"
            >
              <p className="text-danger text-xs font-semibold">
                試合形式を変更すると、記録済みのスコアがリセットされ対戦表が再作成されます。よろしいですか？
              </p>
              <div className="grid grid-cols-2 gap-2">
                <button
                  ref={modeCancelBtnRef}
                  type="button"
                  onClick={() => {
                    pendingModeFocusRef.current = 'mode';
                    setPendingModeChange(null);
                  }}
                  className="border-border-subtle bg-surface-card text-ink-primary hover:bg-surface-subtle min-h-[44px] min-w-[44px] rounded-xl border px-3 py-2 text-xs font-bold transition-colors motion-reduce:transition-none"
                >
                  キャンセル
                </button>
                <button
                  type="button"
                  onClick={() => {
                    pendingModeFocusRef.current = 'mode';
                    updateSetup({ mode: activePendingModeChange });
                    setPendingModeChange(null);
                  }}
                  className="bg-danger min-h-[44px] min-w-[44px] rounded-xl px-3 py-2 text-xs font-bold text-white transition-opacity hover:opacity-90 motion-reduce:transition-none"
                >
                  変更して再作成
                </button>
              </div>
            </div>
          ) : null}
        </div>

        <section
          aria-label="基本設定"
          className="border-border-subtle bg-surface-card divide-border-subtle divide-y rounded-2xl border"
        >
          <PlayerCountSection
            playerCount={players.length}
            activeCount={activeCount}
            minRequiredPlayers={minRequiredPlayers}
            maxPlayers={MAX_PLAYERS}
            onChangeCount={(playerCount) => updateSetup({ playerCount })}
          />

          <CourtCountSelector
            courtIds={config.courtIds}
            effectiveCourts={effectiveCourts}
            activeCount={activeCount}
            minRequiredPlayers={minRequiredPlayers}
            maxPlayableCourts={maxPlayableCourts}
            onSelectCourtCount={(courtCount) => updateSetup({ courtCount })}
          />

          <div className="flex items-center justify-between gap-2 p-4">
            <div className="flex min-w-0 flex-col gap-0.5">
              <span className="text-ink-primary text-base font-bold whitespace-nowrap">
                試合数
              </span>
              {lockedRoundsCount > 0 ? (
                <span className="text-ink-secondary text-xs tabular-nums">
                  {`第${lockedRoundsCount}試合まで進行・記録済`}
                </span>
              ) : null}
            </div>

            <div className="flex shrink-0 items-center gap-1.5 sm:gap-2">
              <button
                type="button"
                aria-label="試合数を減らす"
                disabled={config.targetRounds <= minTargetRounds}
                onClick={() =>
                  updateSetup({
                    targetRounds: Math.max(
                      minTargetRounds,
                      config.targetRounds - 1,
                    ),
                  })
                }
                className="bg-surface-subtle text-ink-primary hover:bg-border-subtle/60 inline-flex min-h-[44px] min-w-[44px] items-center justify-center rounded-xl transition-transform active:scale-[0.96] disabled:cursor-not-allowed disabled:opacity-40 motion-reduce:transition-none motion-reduce:active:scale-100"
              >
                <Minus className="h-5 w-5" aria-hidden="true" />
              </button>

              <span className="text-ink-primary min-w-[64px] text-center font-mono text-lg font-bold whitespace-nowrap tabular-nums sm:text-xl">
                {`${config.targetRounds}試合`}
              </span>

              <button
                type="button"
                aria-label="試合数を増やす"
                disabled={config.targetRounds >= MAX_TARGET_ROUNDS}
                onClick={() =>
                  updateSetup({
                    targetRounds: Math.min(
                      MAX_TARGET_ROUNDS,
                      Math.max(minTargetRounds, config.targetRounds + 1),
                    ),
                  })
                }
                className="bg-surface-subtle text-ink-primary hover:bg-border-subtle/60 inline-flex min-h-[44px] min-w-[44px] items-center justify-center rounded-xl transition-transform active:scale-[0.96] disabled:cursor-not-allowed disabled:opacity-40 motion-reduce:transition-none motion-reduce:active:scale-100"
              >
                <Plus className="h-5 w-5" aria-hidden="true" />
              </button>
            </div>
          </div>
        </section>

        <SessionOptionsSection
          players={players}
          balanceTiers={config.balanceTiers}
          timerEnabled={timerEnabled}
          timerSeconds={config.timerSeconds}
          onOpenRoster={() => setRosterOpen(true)}
          onToggleBalanceTiers={(balanceTiers) => updateSetup({ balanceTiers })}
          onToggleTimerEnabled={(enabled) => setTimerEnabled(enabled)}
          onChangeTimerSeconds={(timerSeconds) => updateSetup({ timerSeconds })}
          onResetSession={() => {
            setPendingModeChange(null);
            resetSession();
          }}
        />
      </div>

      <footer className="pt-1">
        <button
          type="button"
          disabled={!canStart}
          onClick={() => void navigate('/match')}
          className="bg-primary text-surface-card inline-flex min-h-[52px] w-full items-center justify-center gap-2 rounded-2xl px-6 py-3.5 text-base font-bold transition-transform hover:opacity-95 active:scale-[0.99] disabled:cursor-not-allowed disabled:opacity-45 motion-reduce:transition-none motion-reduce:active:scale-100"
        >
          <span>対戦表を作成 →</span>
        </button>
      </footer>

      <RosterSheet open={rosterOpen} onOpenChange={setRosterOpen} />
    </div>
  );
}
