import { type RefObject, useRef } from 'react';
import { RotateCcw } from 'lucide-react';
import { calculatePlayerStats, MAX_PLAYERS, type PlayerStats } from '@/domain';
import { BottomSheet } from '@/shared/ui';
import { isDefaultPlayerName, useSessionStore } from '@/state';
import { AddPlayerBar } from './AddPlayerBar';
import { PlayerRow } from './PlayerRow';

export interface RosterSheetProps {
  readonly open: boolean;
  readonly onOpenChange: (open: boolean) => void;
  readonly returnFocusRef?: RefObject<HTMLElement | null>;
}

function isRosterPlayerNameInput(
  element: Element | null,
  container: HTMLElement | null,
): element is HTMLElement {
  return (
    element instanceof HTMLElement &&
    element.dataset.playerNameInput === 'true' &&
    (container?.contains(element) ?? false)
  );
}

function tryFocusElement(target: HTMLElement | null): boolean {
  if (!target) {
    return false;
  }

  target.focus();

  return document.activeElement === target;
}

export function RosterSheet({
  open,
  onOpenChange,
  returnFocusRef,
}: RosterSheetProps) {
  const players = useSessionStore((state) => state.players);
  const rounds = useSessionStore((state) => state.rounds);
  const balanceTiers = useSessionStore((state) => state.config.balanceTiers);
  const addPlayer = useSessionStore((state) => state.addPlayer);
  const updatePlayer = useSessionStore((state) => state.updatePlayer);
  const removePlayer = useSessionStore((state) => state.removePlayer);
  const togglePlayerActive = useSessionStore(
    (state) => state.togglePlayerActive,
  );
  const resetPlayerNames = useSessionStore((state) => state.resetPlayerNames);
  const addPlayerInputRef = useRef<HTMLInputElement | null>(null);
  const closeButtonRef = useRef<HTMLButtonElement | null>(null);
  const rosterListRef = useRef<HTMLElement | null>(null);

  const activeCount = players.filter((player) => player.active).length;

  const hasCustomNames = players.some(
    (player) => !isDefaultPlayerName(player.name, player.number),
  );

  const statsByPlayerId = new Map<string, PlayerStats>(
    calculatePlayerStats(players, rounds).map((entry) => [
      entry.playerId,
      entry,
    ]),
  );

  const handleOpenChange = (nextOpen: boolean) => {
    if (!nextOpen) {
      const activeEl = document.activeElement;

      if (isRosterPlayerNameInput(activeEl, rosterListRef.current)) {
        // Flush PlayerRow's onBlur before BottomSheet unmounts it so
        // Safari/touch/AT closes revert empty/whitespace edits to preEditNameRef.
        activeEl.blur();
      }
    }

    onOpenChange(nextOpen);
  };

  const handleResetPlayerNames = () => {
    // Move focus before resetting so Safari/touch/AT activations flush any
    // focused PlayerRow input's onBlur before the store reset instead of
    // overwriting reset names with stale editing state.
    const addInput = addPlayerInputRef.current;
    const closeButton = closeButtonRef.current;
    const dialog =
      rosterListRef.current?.closest<HTMLElement>('[role="dialog"]') ?? null;

    const movedFocus =
      tryFocusElement(addInput && !addInput.disabled ? addInput : null) ||
      tryFocusElement(
        closeButton && !closeButton.disabled ? closeButton : null,
      ) ||
      tryFocusElement(dialog);

    if (!movedFocus) {
      const activeEl = document.activeElement;

      if (isRosterPlayerNameInput(activeEl, rosterListRef.current)) {
        activeEl.blur();
      }
    }

    resetPlayerNames();
  };

  return (
    <BottomSheet
      open={open}
      onOpenChange={handleOpenChange}
      returnFocusRef={returnFocusRef}
      closeButtonRef={closeButtonRef}
      onEscapeKeyDown={(event) => {
        if (
          isRosterPlayerNameInput(document.activeElement, rosterListRef.current)
        ) {
          event.preventDefault();
        }
      }}
      title="メンバー調整"
      headerRight={
        <span className="bg-surface-subtle text-ink-secondary rounded-full px-2.5 py-1 text-xs font-semibold whitespace-nowrap tabular-nums">
          参加中 {activeCount}名 / 全{players.length}名
        </span>
      }
    >
      <div className="flex flex-col gap-3">
        <div className="border-border-subtle border-b pb-3">
          <AddPlayerBar
            playerCount={players.length}
            maxPlayers={MAX_PLAYERS}
            balanceTiers={balanceTiers}
            inputRef={addPlayerInputRef}
            onAddPlayer={addPlayer}
          />
        </div>

        <section
          ref={rosterListRef}
          aria-label="メンバー一覧"
          className="divide-border-subtle flex flex-col divide-y"
        >
          {players.map((player) => (
            <PlayerRow
              key={player.id}
              player={player}
              stats={statsByPlayerId.get(player.id)}
              balanceTiers={balanceTiers}
              onUpdatePlayer={updatePlayer}
              onToggleActive={togglePlayerActive}
              onRemovePlayer={removePlayer}
            />
          ))}
        </section>

        {hasCustomNames ? (
          <div className="border-border-subtle flex justify-center border-t pt-2">
            <button
              type="button"
              onClick={handleResetPlayerNames}
              className="text-ink-secondary hover:bg-surface-subtle hover:text-ink-primary inline-flex min-h-[44px] items-center gap-1.5 rounded-xl px-4 text-xs font-semibold transition-colors duration-150"
            >
              <RotateCcw className="h-3.5 w-3.5" aria-hidden="true" />
              <span>名前を初期状態に戻す</span>
            </button>
          </div>
        ) : null}
      </div>
    </BottomSheet>
  );
}
