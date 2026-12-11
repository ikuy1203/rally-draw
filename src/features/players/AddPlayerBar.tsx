import { type FormEvent, useRef, useState } from 'react';
import { AlertCircle, Info, UserPlus } from 'lucide-react';
import type { SkillTier } from '@/domain';
import { cn } from '@/shared/lib/cn';
import type { Translations } from '@/state';

const SKILL_TIERS: readonly SkillTier[] = ['A', 'B', 'C'];

export interface AddPlayerBarProps {
  readonly playerCount: number;
  readonly maxPlayers: number;
  readonly t: Translations;
  readonly onAddPlayer: (name: string, tier?: SkillTier) => void;
}

function getTierButtonClasses(tier: SkillTier, selected: boolean): string {
  if (!selected) {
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

export function AddPlayerBar({
  playerCount,
  maxPlayers,
  t,
  onAddPlayer,
}: AddPlayerBarProps) {
  const [name, setName] = useState('');
  const [selectedTier, setSelectedTier] = useState<SkillTier>('B');
  const inputRef = useRef<HTMLInputElement>(null);

  const isAtMax = playerCount >= maxPlayers;

  const handleSubmit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();

    if (isAtMax) {
      return;
    }

    const trimmed = name.trim();

    if (trimmed.length === 0) {
      inputRef.current?.focus();

      return;
    }

    onAddPlayer(trimmed, selectedTier);
    setName('');
    setSelectedTier('B');
  };

  return (
    <section
      aria-label={t.players.addPlaceholder}
      className="border-border-subtle bg-surface-card dark:border-dark-border dark:bg-dark-card rounded-2xl border p-4"
    >
      <form onSubmit={handleSubmit} className="flex flex-col gap-3">
        <div className="flex flex-col gap-2 sm:flex-row sm:items-center">
          <input
            ref={inputRef}
            type="text"
            value={name}
            onChange={(event) => setName(event.target.value)}
            placeholder={t.players.addPlaceholder}
            aria-label={t.players.addInputLabel}
            maxLength={64}
            disabled={isAtMax}
            className={cn(
              'border-border-subtle bg-surface text-ink-primary placeholder:text-ink-secondary focus:border-primary focus:ring-primary/15 dark:border-dark-border dark:bg-dark-surface-elevated dark:text-dark-ink dark:placeholder:text-dark-ink-muted dark:focus:border-secondary dark:focus:ring-secondary/20 min-h-[44px] flex-1 rounded-xl border px-3.5 text-base font-medium focus:ring-2 focus:outline-none disabled:cursor-not-allowed disabled:opacity-60',
            )}
          />

          <div className="flex items-center justify-between gap-2 sm:justify-start">
            <div
              role="group"
              aria-label={t.players.tierLabel}
              className="flex items-center gap-1"
            >
              <span className="text-ink-secondary dark:text-dark-ink-muted mr-1 text-xs font-semibold">
                {t.players.tierLabel}
              </span>
              {SKILL_TIERS.map((tier) => {
                const isSelected = selectedTier === tier;

                return (
                  <button
                    key={tier}
                    type="button"
                    disabled={isAtMax}
                    aria-pressed={isSelected}
                    aria-label={`${t.players.tierLabel} ${tier}`}
                    onClick={() => setSelectedTier(tier)}
                    className={cn(
                      'inline-flex min-h-[44px] min-w-[44px] items-center justify-center rounded-full border font-mono text-xs font-bold transition-colors duration-150 disabled:cursor-not-allowed disabled:opacity-50',
                      getTierButtonClasses(tier, isSelected),
                    )}
                  >
                    {tier}
                  </button>
                );
              })}
            </div>

            <button
              type="submit"
              disabled={isAtMax}
              className="bg-primary hover:bg-primary/90 dark:bg-secondary dark:text-dark-bg dark:hover:bg-secondary/90 inline-flex min-h-[44px] shrink-0 items-center justify-center gap-1.5 rounded-xl px-4 text-sm font-bold text-white transition-transform duration-150 active:scale-[0.98] disabled:cursor-not-allowed disabled:opacity-50"
            >
              <UserPlus className="h-4 w-4" aria-hidden="true" />
              <span>{t.players.addButton}</span>
            </button>
          </div>
        </div>

        {isAtMax ? (
          <p
            role="status"
            className="bg-danger flex items-center gap-1.5 rounded-lg px-3 py-2 text-xs font-semibold text-white dark:bg-red-950/90 dark:text-red-100"
          >
            <AlertCircle className="h-4 w-4 shrink-0" aria-hidden="true" />
            <span>{t.players.maxPlayersReached}</span>
          </p>
        ) : (
          <p className="text-ink-secondary dark:text-dark-ink-muted flex items-start gap-1.5 text-xs leading-relaxed">
            <Info className="mt-0.5 h-3.5 w-3.5 shrink-0" aria-hidden="true" />
            <span>{t.players.lateJoinHint}</span>
          </p>
        )}
      </form>
    </section>
  );
}
