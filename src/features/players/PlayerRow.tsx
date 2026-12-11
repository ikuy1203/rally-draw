import { useRef, useState } from 'react';
import * as Switch from '@radix-ui/react-switch';
import { Trash2 } from 'lucide-react';
import type { Player, PlayerStats, SkillTier } from '@/domain';
import { cn } from '@/shared/lib/cn';
import type { Translations } from '@/state';

const SKILL_TIERS: readonly SkillTier[] = ['A', 'B', 'C'];

export interface PlayerRowProps {
  readonly player: Player;
  readonly stats?: PlayerStats;
  readonly t: Translations;
  readonly onUpdatePlayer: (
    playerId: string,
    patch: { readonly name?: string; readonly tier?: SkillTier },
  ) => void;
  readonly onToggleActive: (playerId: string) => void;
  readonly onRemovePlayer: (playerId: string) => void;
}

function getTierClasses(tier: SkillTier, active: boolean): string {
  if (!active) {
    return 'border-border-subtle bg-surface-subtle text-ink-secondary hover:bg-slate-200 hover:text-ink-primary dark:border-dark-border dark:bg-dark-surface-elevated dark:text-dark-ink-muted dark:hover:bg-dark-border dark:hover:text-dark-ink';
  }

  if (tier === 'A') {
    return 'border-primary bg-primary text-secondary dark:border-secondary dark:bg-secondary dark:text-dark-bg';
  }

  if (tier === 'B') {
    return 'border-court-surface bg-court-surface text-white dark:border-emerald-400/60 dark:bg-court-surface dark:text-white';
  }

  return 'border-slate-700 bg-slate-700 text-white dark:border-dark-ink-muted dark:bg-dark-ink-muted dark:text-dark-bg';
}

export function PlayerRow({
  player,
  stats,
  t,
  onUpdatePlayer,
  onToggleActive,
  onRemovePlayer,
}: PlayerRowProps) {
  const [editingValue, setEditingValue] = useState<string | null>(null);
  const preEditNameRef = useRef(player.name);
  const isCancellingRef = useRef(false);

  const currentTier: SkillTier = player.tier ?? 'B';
  const gamesScheduled = stats?.gamesScheduled ?? 0;
  const restCount = stats?.restCount ?? 0;
  const displayValue = editingValue ?? player.name;

  return (
    <article
      className={cn(
        'flex flex-col gap-2.5 rounded-2xl border p-3 transition-colors duration-150',
        player.active
          ? 'border-border-subtle bg-surface-card dark:border-dark-border dark:bg-dark-card'
          : 'bg-resting-bg/35 dark:bg-dark-card/80 border-amber-300/80 dark:border-amber-500/30',
      )}
    >
      <div className="flex items-center gap-2">
        <span
          className={cn(
            'inline-flex h-8 min-w-[2.25rem] shrink-0 items-center justify-center rounded-md px-2 font-mono text-xs font-bold tabular-nums',
            player.active
              ? 'bg-surface-subtle text-ink-primary dark:bg-dark-surface-elevated dark:text-dark-ink'
              : 'bg-resting-bg text-resting-ink dark:bg-amber-950/70 dark:text-amber-200',
          )}
        >
          #{player.number}
        </span>

        <input
          type="text"
          value={displayValue}
          maxLength={64}
          aria-label={t.players.formatNameInputLabel(player.number)}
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

            const trimmed = (editingValue ?? player.name).trim().slice(0, 64);

            if (trimmed.length > 0) {
              onUpdatePlayer(player.id, { name: trimmed });
            }

            setEditingValue(null);
          }}
          onKeyDown={(event) => {
            if (event.key === 'Enter') {
              event.currentTarget.blur();
            } else if (event.key === 'Escape') {
              isCancellingRef.current = true;
              onUpdatePlayer(player.id, { name: preEditNameRef.current });
              setEditingValue(null);
              event.currentTarget.blur();
            }
          }}
          className="text-ink-primary hover:border-border-subtle focus:border-primary focus:bg-surface focus:ring-primary/15 dark:text-dark-ink dark:hover:border-dark-border dark:focus:border-secondary dark:focus:bg-dark-surface-elevated dark:focus:ring-secondary/20 min-h-[44px] min-w-0 flex-1 rounded-xl border border-transparent bg-transparent px-2.5 text-base font-semibold transition-colors duration-150 focus:ring-2 focus:outline-none"
        />

        <button
          type="button"
          onClick={() => onRemovePlayer(player.id)}
          aria-label={t.players.formatRemovePlayerAria(player.name)}
          className="border-border-subtle bg-surface text-ink-secondary hover:border-danger/40 hover:text-danger dark:border-dark-border dark:bg-dark-surface-elevated dark:text-dark-ink-muted inline-flex min-h-[44px] min-w-[44px] shrink-0 items-center justify-center rounded-xl border transition-colors duration-150 hover:bg-red-50 dark:hover:border-red-500/40 dark:hover:bg-red-950/60 dark:hover:text-red-300"
        >
          <Trash2 className="h-4 w-4" aria-hidden="true" />
        </button>
      </div>

      <div className="flex flex-wrap items-center justify-between gap-2">
        <div
          role="group"
          aria-label={t.players.formatTierAriaLabel(player.name, currentTier)}
          className="flex items-center gap-1"
        >
          {SKILL_TIERS.map((tier) => {
            const isSelected = currentTier === tier;

            return (
              <button
                key={tier}
                type="button"
                aria-pressed={isSelected}
                aria-label={t.players.formatTierAriaLabel(player.name, tier)}
                onClick={() => onUpdatePlayer(player.id, { tier })}
                className={cn(
                  'inline-flex min-h-[44px] min-w-[44px] items-center justify-center rounded-full border font-mono text-xs font-bold transition-colors duration-150',
                  getTierClasses(tier, isSelected),
                )}
              >
                {tier}
              </button>
            );
          })}
        </div>

        <div className="flex items-center gap-2">
          <span className="border-border-subtle bg-surface-subtle text-ink-primary dark:border-dark-border dark:bg-dark-surface-elevated dark:text-dark-ink inline-flex min-h-[32px] items-center rounded-full border px-2.5 font-mono text-xs font-semibold tabular-nums">
            {t.players.formatPlayerRecord(gamesScheduled, restCount)}
          </span>

          <Switch.Root
            checked={player.active}
            onCheckedChange={() => onToggleActive(player.id)}
            aria-label={t.players.formatToggleStatusAria(
              player.name,
              player.active,
            )}
            className={cn(
              'focus-visible:outline-primary dark:focus-visible:outline-secondary inline-flex min-h-[44px] shrink-0 cursor-pointer items-center gap-2 rounded-full border px-3 transition-colors duration-150 focus-visible:outline-2 focus-visible:outline-offset-2',
              player.active
                ? 'border-success/30 text-success bg-emerald-50 dark:border-emerald-500/40 dark:bg-emerald-950/60 dark:text-emerald-300'
                : 'bg-resting-bg text-resting-ink border-amber-400/70 dark:border-amber-500/40 dark:bg-amber-950/70 dark:text-amber-200',
            )}
          >
            <span
              className={cn(
                'relative inline-flex h-5 w-9 shrink-0 items-center rounded-full transition-colors duration-150',
                player.active
                  ? 'bg-success dark:bg-emerald-500'
                  : 'bg-resting-ink/45 dark:bg-amber-700',
              )}
            >
              <Switch.Thumb className="block h-4 w-4 translate-x-0.5 rounded-full bg-white shadow-xs transition-transform duration-150 data-[state=checked]:translate-x-[18px]" />
            </span>
            <span className="text-xs font-bold whitespace-nowrap">
              {player.active ? t.players.statusActive : t.players.statusBreak}
            </span>
          </Switch.Root>
        </div>
      </div>
    </article>
  );
}
