import { useRef, useState } from 'react';
import { Trash2 } from 'lucide-react';
import type { Player, PlayerStats, SkillTier } from '@/domain';
import { cn } from '@/shared/lib/cn';
import { MAX_PLAYER_NAME_LENGTH, truncatePlayerName } from '@/state';

const SKILL_TIERS: readonly SkillTier[] = ['A', 'B', 'C'];

export interface PlayerRowProps {
  readonly player: Player;
  readonly stats?: PlayerStats;
  readonly balanceTiers: boolean;
  readonly onUpdatePlayer: (
    playerId: string,
    patch: { readonly name?: string; readonly tier?: SkillTier },
  ) => void;
  readonly onToggleActive: (playerId: string) => void;
  readonly onRemovePlayer: (playerId: string) => void;
}

export function PlayerRow({
  player,
  stats,
  balanceTiers,
  onUpdatePlayer,
  onToggleActive,
  onRemovePlayer,
}: PlayerRowProps) {
  const [editingValue, setEditingValue] = useState<string | null>(null);
  const preEditNameRef = useRef(player.name);
  const isCancellingRef = useRef(false);

  const currentTier: SkillTier = player.tier ?? 'B';
  const gamesScheduled = stats?.gamesScheduled ?? 0;
  const displayValue = editingValue ?? player.name;

  return (
    <div className="flex flex-col gap-1.5 py-2">
      <div className="flex min-h-[48px] items-center justify-between gap-2">
        <div className="flex min-w-0 flex-1 items-center gap-2">
          <span className="text-mono-badge text-ink-secondary w-7 shrink-0 font-mono font-bold tabular-nums">
            #{player.number}
          </span>

          <input
            type="text"
            value={displayValue}
            maxLength={MAX_PLAYER_NAME_LENGTH}
            data-player-name-input="true"
            aria-label={`#${player.number} の名前`}
            onFocus={() => {
              isCancellingRef.current = false;
              preEditNameRef.current = player.name;
              setEditingValue(player.name);
            }}
            onChange={(event) => {
              const nextValue = event.target.value;
              setEditingValue(nextValue);

              if (nextValue.trim().length > 0) {
                onUpdatePlayer(player.id, { name: nextValue });
              }
            }}
            onBlur={() => {
              if (isCancellingRef.current) {
                isCancellingRef.current = false;
                setEditingValue(null);

                return;
              }

              const trimmed = truncatePlayerName(
                (editingValue ?? player.name).trim(),
              );

              if (trimmed.length > 0) {
                onUpdatePlayer(player.id, { name: trimmed });
              } else {
                onUpdatePlayer(player.id, { name: preEditNameRef.current });
              }

              setEditingValue(null);
            }}
            onKeyDown={(event) => {
              if (event.nativeEvent.isComposing || event.keyCode === 229) {
                return;
              }

              if (event.key === 'Enter') {
                event.currentTarget.blur();
              } else if (event.key === 'Escape') {
                isCancellingRef.current = true;
                onUpdatePlayer(player.id, { name: preEditNameRef.current });
                setEditingValue(null);
                event.currentTarget.blur();
              }
            }}
            className={cn(
              'hover:bg-surface-subtle/60 focus:border-primary focus:bg-surface-card min-h-[44px] min-w-0 flex-1 rounded-lg border border-transparent bg-transparent px-2 text-base font-semibold transition-colors duration-150 focus:outline-none',
              player.active ? 'text-ink-primary' : 'text-ink-secondary',
            )}
          />
        </div>

        <div className="flex shrink-0 items-center gap-1 sm:gap-1.5">
          <span className="text-ink-secondary hidden text-xs whitespace-nowrap tabular-nums min-[360px]:inline">
            {gamesScheduled}試合
          </span>

          <button
            type="button"
            aria-label={
              player.active
                ? `参加中：${player.name}を休憩中にする`
                : `休憩中：${player.name}を参加中に戻す`
            }
            onClick={() => onToggleActive(player.id)}
            className={cn(
              'inline-flex min-h-[44px] items-center justify-center rounded-full px-3 text-xs font-bold whitespace-nowrap transition-colors duration-150',
              player.active
                ? 'bg-primary-subtle text-primary hover:bg-primary-subtle/80'
                : 'bg-resting-bg text-resting-ink hover:bg-resting-bg/80',
            )}
          >
            {player.active ? '参加中' : '休憩中'}
          </button>

          <button
            type="button"
            onClick={() => onRemovePlayer(player.id)}
            aria-label={`${player.name}を削除`}
            className="text-ink-secondary hover:bg-danger/10 hover:text-danger inline-flex min-h-[44px] min-w-[44px] shrink-0 items-center justify-center rounded-full transition-colors duration-150"
          >
            <Trash2 className="h-4 w-4" aria-hidden="true" />
          </button>
        </div>
      </div>

      {balanceTiers ? (
        <div
          role="group"
          aria-label={`${player.name}のランク`}
          className="flex items-center gap-1.5 pb-1 pl-9"
        >
          <span className="text-ink-secondary mr-1 text-xs font-medium">
            ランク
          </span>
          {SKILL_TIERS.map((tier) => {
            const isSelected = currentTier === tier;

            return (
              <button
                key={tier}
                type="button"
                aria-pressed={isSelected}
                aria-label={`${player.name}のランク ${tier}`}
                onClick={() => onUpdatePlayer(player.id, { tier })}
                className={cn(
                  'inline-flex min-h-[44px] min-w-[44px] items-center justify-center rounded-full border font-mono text-xs font-bold transition-colors duration-150',
                  isSelected
                    ? 'border-primary bg-primary text-surface-card'
                    : 'border-border-subtle bg-surface-subtle text-ink-secondary hover:text-ink-primary',
                )}
              >
                {tier}
              </button>
            );
          })}
        </div>
      ) : null}
    </div>
  );
}
