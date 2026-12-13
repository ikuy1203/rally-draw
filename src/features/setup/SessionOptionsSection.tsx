import { useId, useLayoutEffect, useRef, useState } from 'react';
import * as Switch from '@radix-ui/react-switch';
import { ChevronRight, RotateCcw, Users } from 'lucide-react';
import type { Player } from '@/domain';
import { isDefaultPlayerName } from '@/state';

const TIMER_PRESET_MINUTES = [5, 7, 10, 12] as const;

export interface SessionOptionsSectionProps {
  readonly players: readonly Player[];
  readonly balanceTiers: boolean;
  readonly timerEnabled: boolean;
  readonly timerSeconds: number;
  readonly onOpenRoster: () => void;
  readonly onToggleBalanceTiers: (balance: boolean) => void;
  readonly onToggleTimerEnabled: (enabled: boolean) => void;
  readonly onChangeTimerSeconds: (seconds: number) => void;
  readonly onResetSession: () => void;
}

function buildOptionsSummary(
  players: readonly Player[],
  timerEnabled: boolean,
  timerSeconds: number,
  balanceTiers: boolean,
): string {
  const parts: string[] = [];
  const hasCustomNames = players.some(
    (player) => !isDefaultPlayerName(player.name, player.number),
  );
  const pausedCount = players.filter((player) => !player.active).length;

  if (hasCustomNames) {
    parts.push('名前編集済');
  }

  if (pausedCount > 0) {
    parts.push(`休憩${pausedCount}名`);
  }

  if (timerEnabled) {
    const minutes = Math.max(1, Math.round(timerSeconds / 60));
    parts.push(`タイマー${minutes}分`);
  }

  if (balanceTiers) {
    parts.push('バランス考慮ON');
  }

  if (parts.length === 0) {
    return '未設定（名前・タイマー・バランス）';
  }

  return parts.join('・');
}

export function SessionOptionsSection({
  players,
  balanceTiers,
  timerEnabled,
  timerSeconds,
  onOpenRoster,
  onToggleBalanceTiers,
  onToggleTimerEnabled,
  onChangeTimerSeconds,
  onResetSession,
}: SessionOptionsSectionProps) {
  const [expanded, setExpanded] = useState(false);
  const [confirmingReset, setConfirmingReset] = useState(false);
  const resetTriggerRef = useRef<HTMLButtonElement | null>(null);
  const resetCancelRef = useRef<HTMLButtonElement | null>(null);
  const pendingResetFocusRef = useRef<'cancel' | 'trigger' | null>(null);
  const panelId = useId();
  const balanceSwitchId = useId();
  const timerSwitchId = useId();

  useLayoutEffect(() => {
    if (!expanded) {
      pendingResetFocusRef.current = null;

      return;
    }

    if (pendingResetFocusRef.current === 'cancel' && confirmingReset) {
      pendingResetFocusRef.current = null;
      resetCancelRef.current?.focus();
    } else if (pendingResetFocusRef.current === 'trigger' && !confirmingReset) {
      pendingResetFocusRef.current = null;
      resetTriggerRef.current?.focus();
    }
  }, [confirmingReset, expanded]);

  const hasCustomNames = players.some(
    (player) => !isDefaultPlayerName(player.name, player.number),
  );
  const summary = buildOptionsSummary(
    players,
    timerEnabled,
    timerSeconds,
    balanceTiers,
  );

  return (
    <section
      aria-label="詳細オプション"
      className="border-border-subtle bg-surface-card rounded-2xl border"
    >
      <button
        type="button"
        aria-expanded={expanded}
        aria-controls={expanded ? panelId : undefined}
        onClick={() => {
          pendingResetFocusRef.current = null;
          setExpanded((prev) => !prev);
          setConfirmingReset(false);
        }}
        className="flex min-h-[56px] w-full items-center justify-between gap-3 p-4 text-left"
      >
        <div className="flex min-w-0 flex-col gap-1">
          <span className="text-ink-primary text-sm font-bold">
            詳細オプション
          </span>
          <span className="text-ink-secondary text-xs tabular-nums">
            {summary}
          </span>
        </div>
        <ChevronRight
          className={
            expanded
              ? 'text-ink-secondary h-5 w-5 shrink-0 rotate-90 transition-transform duration-150 motion-reduce:transition-none'
              : 'text-ink-secondary h-5 w-5 shrink-0 transition-transform duration-150 motion-reduce:transition-none'
          }
          aria-hidden="true"
        />
      </button>

      {expanded ? (
        <div
          id={panelId}
          className="border-border-subtle divide-border-subtle flex flex-col divide-y border-t px-4"
        >
          <div className="flex flex-col gap-2.5 py-3.5">
            <div className="flex items-center justify-between gap-2">
              <span className="text-ink-primary text-sm font-semibold">
                事前メンバー設定
              </span>
              <span className="text-ink-secondary text-xs tabular-nums">
                {hasCustomNames ? '名前編集済' : `番号（1〜${players.length}）`}
              </span>
            </div>

            <button
              type="button"
              onClick={onOpenRoster}
              className="border-border-subtle bg-surface-subtle text-ink-primary hover:border-primary/40 inline-flex min-h-[44px] w-full items-center justify-center gap-2 rounded-xl border px-4 py-2.5 text-sm font-semibold transition-colors motion-reduce:transition-none"
            >
              <Users className="h-4 w-4 shrink-0" aria-hidden="true" />
              <span>メンバー名・参加状態を編集</span>
            </button>
          </div>

          <div className="flex items-center justify-between gap-3 py-3.5">
            <div className="flex flex-col gap-0.5">
              <label
                htmlFor={balanceSwitchId}
                className="text-ink-primary cursor-pointer text-sm font-semibold"
              >
                レベルバランス考慮
              </label>
              <span className="text-ink-secondary text-xs">
                ONにするとメンバー画面でA/B/Cランクを設定できます
              </span>
            </div>

            <Switch.Root
              id={balanceSwitchId}
              checked={balanceTiers}
              onCheckedChange={onToggleBalanceTiers}
              className="group focus-visible:ring-primary inline-flex min-h-[44px] min-w-[52px] shrink-0 cursor-pointer items-center justify-center rounded-full focus-visible:ring-2 focus-visible:outline-none"
            >
              <span className="border-ink-secondary/70 bg-border-subtle group-data-[state=checked]:bg-primary flex h-7 w-12 items-center rounded-full border p-0.5 transition-colors group-data-[state=checked]:border-transparent motion-reduce:transition-none">
                <Switch.Thumb className="border-ink-secondary/65 bg-surface-card block h-[22px] w-[22px] rounded-full border shadow-xs transition-transform data-[state=checked]:translate-x-5 data-[state=checked]:border-transparent motion-reduce:transition-none" />
              </span>
            </Switch.Root>
          </div>

          <div className="flex flex-col gap-3 py-3.5">
            <div className="flex items-center justify-between gap-3">
              <div className="flex flex-col gap-0.5">
                <label
                  htmlFor={timerSwitchId}
                  className="text-ink-primary cursor-pointer text-sm font-semibold"
                >
                  試合タイマーを使用
                </label>
                <span className="text-ink-secondary text-xs tabular-nums">
                  {timerEnabled
                    ? `対戦表に${Math.max(1, Math.round(timerSeconds / 60))}分タイマーを表示`
                    : '必要な時だけ対戦表にカウントダウンを表示'}
                </span>
              </div>

              <Switch.Root
                id={timerSwitchId}
                checked={timerEnabled}
                onCheckedChange={onToggleTimerEnabled}
                className="group focus-visible:ring-primary inline-flex min-h-[44px] min-w-[52px] shrink-0 cursor-pointer items-center justify-center rounded-full focus-visible:ring-2 focus-visible:outline-none"
              >
                <span className="border-ink-secondary/70 bg-border-subtle group-data-[state=checked]:bg-primary flex h-7 w-12 items-center rounded-full border p-0.5 transition-colors group-data-[state=checked]:border-transparent motion-reduce:transition-none">
                  <Switch.Thumb className="border-ink-secondary/65 bg-surface-card block h-[22px] w-[22px] rounded-full border shadow-xs transition-transform data-[state=checked]:translate-x-5 data-[state=checked]:border-transparent motion-reduce:transition-none" />
                </span>
              </Switch.Root>
            </div>

            {timerEnabled ? (
              <div
                role="group"
                aria-label="タイマー時間プリセット"
                className="grid grid-cols-4 gap-2"
              >
                {TIMER_PRESET_MINUTES.map((minutes) => {
                  const presetSeconds = minutes * 60;
                  const isSelected = timerSeconds === presetSeconds;

                  return (
                    <button
                      key={minutes}
                      type="button"
                      aria-pressed={isSelected}
                      onClick={() => onChangeTimerSeconds(presetSeconds)}
                      className={
                        isSelected
                          ? 'bg-primary text-surface-card inline-flex min-h-[44px] min-w-[44px] items-center justify-center rounded-xl px-2 py-2 text-xs font-bold tabular-nums transition-colors motion-reduce:transition-none'
                          : 'bg-surface-subtle text-ink-primary hover:bg-border-subtle/60 inline-flex min-h-[44px] min-w-[44px] items-center justify-center rounded-xl px-2 py-2 text-xs font-semibold tabular-nums transition-colors motion-reduce:transition-none'
                      }
                    >
                      {`${minutes}分`}
                    </button>
                  );
                })}
              </div>
            ) : null}
          </div>

          <div className="py-3.5">
            {confirmingReset ? (
              <div
                role="region"
                aria-label="設定と記録を初期化"
                className="border-danger/30 bg-danger/10 flex flex-col gap-3 rounded-xl border p-3"
              >
                <p className="text-danger text-xs font-semibold">
                  現在の設定・対戦表・スコア記録をすべて初期状態に戻しますか？
                </p>
                <div className="grid grid-cols-2 gap-2">
                  <button
                    ref={resetCancelRef}
                    type="button"
                    onClick={() => {
                      pendingResetFocusRef.current = 'trigger';
                      setConfirmingReset(false);
                    }}
                    className="border-border-subtle bg-surface-card text-ink-primary hover:bg-surface-subtle min-h-[44px] min-w-[44px] rounded-xl border px-3 py-2 text-xs font-bold transition-colors motion-reduce:transition-none"
                  >
                    キャンセル
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      pendingResetFocusRef.current = 'trigger';
                      onResetSession();
                      setConfirmingReset(false);
                    }}
                    className="bg-danger min-h-[44px] min-w-[44px] rounded-xl px-3 py-2 text-xs font-bold text-white transition-opacity hover:opacity-90 motion-reduce:transition-none"
                  >
                    初期化する
                  </button>
                </div>
              </div>
            ) : (
              <button
                ref={resetTriggerRef}
                type="button"
                onClick={() => {
                  pendingResetFocusRef.current = 'cancel';
                  setConfirmingReset(true);
                }}
                className="border-danger/30 bg-danger/10 text-danger hover:bg-danger/15 inline-flex min-h-[44px] w-full items-center justify-center gap-2 rounded-xl border px-4 py-2.5 text-sm font-semibold transition-colors motion-reduce:transition-none"
              >
                <RotateCcw className="h-4 w-4 shrink-0" aria-hidden="true" />
                <span>設定と記録を初期化</span>
              </button>
            )}
          </div>
        </div>
      ) : null}
    </section>
  );
}
