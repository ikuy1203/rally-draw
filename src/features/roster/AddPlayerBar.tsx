import { type FormEvent, type RefObject, useState } from 'react';
import { AlertCircle } from 'lucide-react';
import type { SkillTier } from '@/domain';
import { cn } from '@/shared/lib/cn';
import { MAX_PLAYER_NAME_LENGTH } from '@/state';

const SKILL_TIERS: readonly SkillTier[] = ['A', 'B', 'C'];

export interface AddPlayerBarProps {
  readonly playerCount: number;
  readonly maxPlayers: number;
  readonly balanceTiers: boolean;
  readonly inputRef?: RefObject<HTMLInputElement | null>;
  readonly onAddPlayer: (name: string, tier?: SkillTier) => void;
}

export function AddPlayerBar({
  playerCount,
  maxPlayers,
  balanceTiers,
  inputRef,
  onAddPlayer,
}: AddPlayerBarProps) {
  const [name, setName] = useState('');
  const [selectedTier, setSelectedTier] = useState<SkillTier>('B');

  const isAtMax = playerCount >= maxPlayers;

  const handleSubmit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();

    if (isAtMax) {
      return;
    }

    onAddPlayer(name.trim(), balanceTiers ? selectedTier : undefined);
    setName('');
    setSelectedTier('B');
  };

  return (
    <form onSubmit={handleSubmit} className="flex flex-col gap-2.5">
      <div className="flex items-center gap-2">
        <input
          ref={inputRef}
          type="text"
          value={name}
          onChange={(event) => setName(event.target.value)}
          placeholder="途中参加の名前（空欄で自動追加）"
          aria-label="途中参加の名前"
          maxLength={MAX_PLAYER_NAME_LENGTH}
          disabled={isAtMax}
          className="border-border-subtle bg-surface-subtle text-ink-primary placeholder:text-ink-secondary focus:border-primary focus:bg-surface-card min-h-[44px] min-w-0 flex-1 rounded-xl border px-3.5 text-base font-medium transition-colors duration-150 placeholder:text-xs focus:outline-none disabled:cursor-not-allowed disabled:opacity-60 sm:text-sm sm:placeholder:text-sm"
        />

        <button
          type="submit"
          disabled={isAtMax}
          className="bg-primary text-surface-card hover:bg-primary/90 inline-flex min-h-[44px] shrink-0 items-center justify-center rounded-xl px-4 text-sm font-bold whitespace-nowrap transition-transform duration-150 active:scale-95 disabled:cursor-not-allowed disabled:opacity-50"
        >
          + 追加
        </button>
      </div>

      {balanceTiers ? (
        <div
          role="group"
          aria-label="ランク"
          className="flex items-center gap-1.5"
        >
          <span className="text-ink-secondary mr-1 text-xs font-semibold">
            ランク
          </span>
          {SKILL_TIERS.map((tier) => {
            const isSelected = selectedTier === tier;

            return (
              <button
                key={tier}
                type="button"
                disabled={isAtMax}
                aria-pressed={isSelected}
                aria-label={`ランク ${tier}`}
                onClick={() => setSelectedTier(tier)}
                className={cn(
                  'inline-flex min-h-[44px] min-w-[44px] items-center justify-center rounded-full border font-mono text-xs font-bold transition-colors duration-150 disabled:cursor-not-allowed disabled:opacity-50',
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

      {isAtMax ? (
        <p
          role="status"
          className="bg-danger flex items-center gap-1.5 rounded-xl px-3 py-2 text-xs font-semibold text-white"
        >
          <AlertCircle className="h-4 w-4 shrink-0" aria-hidden="true" />
          <span className="tabular-nums">
            最大人数（{maxPlayers}名）に達しています
          </span>
        </p>
      ) : null}
    </form>
  );
}
