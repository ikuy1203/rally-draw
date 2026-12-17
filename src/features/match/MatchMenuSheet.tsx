import { type RefObject, useLayoutEffect, useRef, useState } from 'react';
import {
  ArrowLeft,
  Clock,
  Plus,
  QrCode,
  RotateCcw,
  Scale,
  Shuffle,
  Trophy,
} from 'lucide-react';
import type { AnalyticsTab } from '@/features/analytics';
import { BottomSheet } from '@/shared/ui';
import { MAX_TARGET_ROUNDS } from '@/state';

export interface MatchMenuSheetProps {
  readonly open: boolean;
  readonly onOpenChange: (open: boolean) => void;
  readonly timerEnabled: boolean;
  readonly totalRounds: number;
  readonly canReshuffle?: boolean;
  readonly returnFocusRef?: RefObject<HTMLElement | null>;
  readonly onOpenAnalytics: (tab: AnalyticsTab) => void;
  readonly onOpenShare: () => void;
  readonly onToggleTimer: () => void;
  readonly onExtendRounds: () => void;
  readonly onReshuffle: () => void;
  readonly onNavigateSetup: () => void;
  readonly onResetSession: () => void;
}

export function MatchMenuSheet({
  open,
  onOpenChange,
  timerEnabled,
  totalRounds,
  canReshuffle,
  returnFocusRef,
  onOpenAnalytics,
  onOpenShare,
  onToggleTimer,
  onExtendRounds,
  onReshuffle,
  onNavigateSetup,
  onResetSession,
}: MatchMenuSheetProps) {
  const [confirmingReset, setConfirmingReset] = useState(false);
  const resetTriggerRef = useRef<HTMLButtonElement | null>(null);
  const resetCancelRef = useRef<HTMLButtonElement | null>(null);
  const pendingResetFocusRef = useRef<'cancel' | 'trigger' | null>(null);
  const canExtend = totalRounds < MAX_TARGET_ROUNDS;
  const resolvedCanReshuffle = canReshuffle ?? true;

  useLayoutEffect(() => {
    if (pendingResetFocusRef.current === 'cancel' && confirmingReset) {
      pendingResetFocusRef.current = null;
      resetCancelRef.current?.focus();
    } else if (pendingResetFocusRef.current === 'trigger' && !confirmingReset) {
      pendingResetFocusRef.current = null;
      resetTriggerRef.current?.focus();
    }
  }, [confirmingReset]);

  const handleOpenChange = (nextOpen: boolean) => {
    if (!nextOpen) {
      pendingResetFocusRef.current = null;
      setConfirmingReset(false);
    }

    onOpenChange(nextOpen);
  };

  return (
    <BottomSheet
      open={open}
      onOpenChange={handleOpenChange}
      returnFocusRef={returnFocusRef}
      title="メニュー"
    >
      <div className="flex flex-col gap-2.5">
        <div className="border-border-subtle divide-border-subtle bg-surface-card flex flex-col divide-y overflow-hidden rounded-2xl border">
          <button
            type="button"
            onClick={() => {
              handleOpenChange(false);
              onOpenAnalytics('fairness');
            }}
            className="text-ink-primary hover:bg-surface-subtle flex min-h-[48px] w-full min-w-[44px] items-center gap-3 px-4 py-3 text-left text-sm font-semibold transition-colors duration-150"
          >
            <Scale
              className="text-primary h-4 w-4 shrink-0"
              aria-hidden="true"
            />
            <span>公平性チェック</span>
          </button>

          <button
            type="button"
            onClick={() => {
              handleOpenChange(false);
              onOpenAnalytics('standings');
            }}
            className="text-ink-primary hover:bg-surface-subtle flex min-h-[48px] w-full min-w-[44px] items-center gap-3 px-4 py-3 text-left text-sm font-semibold transition-colors duration-150"
          >
            <Trophy
              className="text-primary h-4 w-4 shrink-0"
              aria-hidden="true"
            />
            <span>戦績・履歴を見る</span>
          </button>

          <button
            type="button"
            onClick={() => {
              handleOpenChange(false);
              onOpenShare();
            }}
            className="text-ink-primary hover:bg-surface-subtle flex min-h-[48px] w-full min-w-[44px] items-center gap-3 px-4 py-3 text-left text-sm font-semibold transition-colors duration-150"
          >
            <QrCode
              className="text-primary h-4 w-4 shrink-0"
              aria-hidden="true"
            />
            <span>QRコード・URLで共有</span>
          </button>
        </div>

        <div className="border-border-subtle divide-border-subtle bg-surface-card flex flex-col divide-y overflow-hidden rounded-2xl border">
          <button
            type="button"
            onClick={() => {
              onToggleTimer();
              handleOpenChange(false);
            }}
            className="text-ink-primary hover:bg-surface-subtle flex min-h-[48px] w-full min-w-[44px] items-center gap-3 px-4 py-3 text-left text-sm font-semibold transition-colors duration-150"
          >
            <Clock
              className="text-ink-secondary h-4 w-4 shrink-0"
              aria-hidden="true"
            />
            <span>
              {timerEnabled ? '試合タイマーを隠す' : '試合タイマーを表示'}
            </span>
          </button>

          <button
            type="button"
            disabled={!canExtend}
            onClick={() => {
              onExtendRounds();
              handleOpenChange(false);
            }}
            className="text-ink-primary hover:bg-surface-subtle flex min-h-[48px] w-full min-w-[44px] items-center gap-3 px-4 py-3 text-left text-sm font-semibold tabular-nums transition-colors duration-150 disabled:cursor-not-allowed disabled:opacity-45"
          >
            <Plus
              className="text-ink-secondary h-4 w-4 shrink-0"
              aria-hidden="true"
            />
            <span>試合数を追加（+5試合）</span>
          </button>

          <button
            type="button"
            disabled={!resolvedCanReshuffle}
            onClick={() => {
              onReshuffle();
              handleOpenChange(false);
            }}
            className="text-ink-primary hover:bg-surface-subtle flex min-h-[48px] w-full min-w-[44px] items-center gap-3 px-4 py-3 text-left text-sm font-semibold transition-colors duration-150 disabled:cursor-not-allowed disabled:opacity-45"
          >
            <Shuffle
              className="text-ink-secondary h-4 w-4 shrink-0"
              aria-hidden="true"
            />
            <span>残り試合を再シャッフル</span>
          </button>
        </div>

        <div className="border-border-subtle divide-border-subtle bg-surface-card flex flex-col divide-y overflow-hidden rounded-2xl border">
          <button
            type="button"
            onClick={() => {
              handleOpenChange(false);
              onNavigateSetup();
            }}
            className="text-ink-primary hover:bg-surface-subtle flex min-h-[48px] w-full min-w-[44px] items-center gap-3 px-4 py-3 text-left text-sm font-semibold transition-colors duration-150"
          >
            <ArrowLeft
              className="text-ink-secondary h-4 w-4 shrink-0"
              aria-hidden="true"
            />
            <span>条件設定へ戻る</span>
          </button>

          {!confirmingReset ? (
            <button
              ref={resetTriggerRef}
              type="button"
              onClick={() => {
                pendingResetFocusRef.current = 'cancel';
                setConfirmingReset(true);
              }}
              className="text-danger hover:bg-surface-subtle flex min-h-[48px] w-full min-w-[44px] items-center gap-3 px-4 py-3 text-left text-sm font-semibold transition-colors duration-150"
            >
              <RotateCcw className="h-4 w-4 shrink-0" aria-hidden="true" />
              <span>最初からやり直す</span>
            </button>
          ) : (
            <div className="bg-surface-subtle flex flex-col gap-2.5 p-3.5">
              <p className="text-ink-primary text-xs font-semibold">
                現在の設定と記録をすべて初期化して条件設定へ戻りますか？
              </p>
              <div className="flex items-center justify-end gap-2">
                <button
                  ref={resetCancelRef}
                  type="button"
                  onClick={() => {
                    pendingResetFocusRef.current = 'trigger';
                    setConfirmingReset(false);
                  }}
                  className="border-border-subtle bg-surface-card text-ink-primary hover:bg-surface inline-flex min-h-[44px] min-w-[44px] items-center justify-center rounded-xl border px-3.5 text-xs font-semibold transition-colors duration-150"
                >
                  キャンセル
                </button>
                <button
                  type="button"
                  onClick={() => {
                    pendingResetFocusRef.current = null;
                    setConfirmingReset(false);
                    onOpenChange(false);
                    onResetSession();
                  }}
                  className="bg-danger inline-flex min-h-[44px] min-w-[44px] items-center justify-center rounded-xl px-4 text-xs font-bold text-white transition-opacity duration-150 hover:opacity-95"
                >
                  初期化する
                </button>
              </div>
            </div>
          )}
        </div>
      </div>
    </BottomSheet>
  );
}
