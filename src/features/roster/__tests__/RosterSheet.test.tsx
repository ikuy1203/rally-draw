import { useRef, useState } from 'react';
import {
  act,
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
  within,
} from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { MAX_PLAYERS } from '@/domain';
import { createInitialSessionState, useSessionStore } from '@/state';
import { RosterSheet } from '../RosterSheet';

function ControlledRosterSheet({
  onOpenChange,
  initialOpen = false,
}: {
  readonly onOpenChange?: (open: boolean) => void;
  readonly initialOpen?: boolean;
}) {
  const [open, setOpen] = useState(initialOpen);
  const triggerRef = useRef<HTMLButtonElement | null>(null);

  return (
    <>
      <button ref={triggerRef} type="button" onClick={() => setOpen(true)}>
        メンバー
      </button>
      <RosterSheet
        open={open}
        returnFocusRef={triggerRef}
        onOpenChange={(nextOpen) => {
          onOpenChange?.(nextOpen);
          setOpen(nextOpen);
        }}
      />
    </>
  );
}

describe('RosterSheet', () => {
  beforeEach(() => {
    localStorage.clear();
    useSessionStore.setState({
      ...createInitialSessionState(),
    });
  });

  afterEach(() => {
    cleanup();
    vi.restoreAllMocks();
  });

  it('renders sheet header, active count pill, game counts, and hides tiers & reset button by default', () => {
    render(<RosterSheet open={true} onOpenChange={vi.fn()} />);

    const dialog = screen.getByRole('dialog');

    expect(
      within(dialog).getByRole('heading', { name: 'メンバー調整' }),
    ).toBeInTheDocument();
    expect(within(dialog).getByText('参加中 8名 / 全8名')).toBeInTheDocument();
    expect(within(dialog).getAllByText('10試合')).toHaveLength(8);
    expect(
      within(dialog).queryByRole('group', { name: /ランク/ }),
    ).not.toBeInTheDocument();
    expect(
      within(dialog).queryByRole('button', { name: '名前を初期状態に戻す' }),
    ).not.toBeInTheDocument();
  });

  it('renames a player, reveals the reset names action, resets all names, and moves focus to a surviving sheet control', async () => {
    const user = userEvent.setup();
    render(<RosterSheet open={true} onOpenChange={vi.fn()} />);

    const player1Input = screen.getByLabelText('#1 の名前');
    const addInput = screen.getByLabelText('途中参加の名前');

    await user.clear(player1Input);
    await user.type(player1Input, '佐藤 健太');

    expect(useSessionStore.getState().players[0]?.name).toBe('佐藤 健太');
    expect(player1Input).toHaveValue('佐藤 健太');

    const resetBtn = screen.getByRole('button', {
      name: '名前を初期状態に戻す',
    });

    await user.click(resetBtn);

    expect(useSessionStore.getState().players[0]?.name).toBe('メンバー 1');
    expect(player1Input).toHaveValue('メンバー 1');
    expect(
      screen.queryByRole('button', { name: '名前を初期状態に戻す' }),
    ).not.toBeInTheDocument();
    expect(addInput).toHaveFocus();
  });

  it('resets custom names cleanly at MAX_PLAYERS and moves focus to close button without capturing stale edit value', async () => {
    const user = userEvent.setup();

    while (useSessionStore.getState().players.length < MAX_PLAYERS) {
      useSessionStore.getState().addPlayer('');
    }

    useSessionStore.getState().updatePlayer('p1', { name: '佐藤' });

    expect(useSessionStore.getState().players).toHaveLength(MAX_PLAYERS);

    render(<RosterSheet open={true} onOpenChange={vi.fn()} />);

    const player1Input = screen.getByLabelText('#1 の名前');
    const addInput = screen.getByLabelText('途中参加の名前');
    const closeBtn = screen.getByRole('button', { name: '閉じる' });

    expect(addInput).toBeDisabled();
    expect(player1Input).toHaveValue('佐藤');

    await user.click(
      screen.getByRole('button', { name: '名前を初期状態に戻す' }),
    );

    expect(useSessionStore.getState().players[0]?.name).toBe('メンバー 1');
    expect(player1Input).toHaveValue('メンバー 1');
    expect(
      screen.queryByRole('button', { name: '名前を初期状態に戻す' }),
    ).not.toBeInTheDocument();
    expect(closeBtn).toHaveFocus();

    await user.click(player1Input);
    expect(player1Input).toHaveFocus();

    await user.tab();
    expect(player1Input).not.toHaveFocus();
    expect(player1Input).toHaveValue('メンバー 1');
    expect(useSessionStore.getState().players[0]?.name).toBe('メンバー 1');
  });

  it('resets player names without overwriting from stale editingValue when reset is activated while input stays focused', async () => {
    const user = userEvent.setup();
    render(<RosterSheet open={true} onOpenChange={vi.fn()} />);

    const player1Input = screen.getByLabelText('#1 の名前');
    const addInput = screen.getByLabelText('途中参加の名前');

    await user.clear(player1Input);
    await user.type(player1Input, '佐藤');
    expect(player1Input).toHaveFocus();

    const resetBtn = screen.getByRole('button', {
      name: '名前を初期状態に戻す',
    });

    fireEvent.click(resetBtn);

    expect(useSessionStore.getState().players[0]?.name).toBe('メンバー 1');
    expect(player1Input).toHaveValue('メンバー 1');
    expect(
      screen.queryByRole('button', { name: '名前を初期状態に戻す' }),
    ).not.toBeInTheDocument();
    expect(addInput).toHaveFocus();
  });

  it('resets player names without reverting to stale preEditNameRef when reset is activated with a cleared focused input', async () => {
    const user = userEvent.setup();
    useSessionStore.getState().updatePlayer('p1', { name: '佐藤' });

    render(<RosterSheet open={true} onOpenChange={vi.fn()} />);

    const player1Input = screen.getByLabelText('#1 の名前');
    const addInput = screen.getByLabelText('途中参加の名前');

    await user.click(player1Input);
    fireEvent.change(player1Input, { target: { value: '' } });

    expect(player1Input).toHaveFocus();
    expect(player1Input).toHaveValue('');

    const resetBtn = screen.getByRole('button', {
      name: '名前を初期状態に戻す',
    });

    fireEvent.click(resetBtn);

    expect(useSessionStore.getState().players[0]?.name).toBe('メンバー 1');
    expect(player1Input).toHaveValue('メンバー 1');
    expect(
      screen.queryByRole('button', { name: '名前を初期状態に戻す' }),
    ).not.toBeInTheDocument();
    expect(addInput).toHaveFocus();
  });

  it('resets player names cleanly at MAX_PLAYERS when reset is activated while input stays focused', async () => {
    const user = userEvent.setup();

    while (useSessionStore.getState().players.length < MAX_PLAYERS) {
      useSessionStore.getState().addPlayer('');
    }

    render(<RosterSheet open={true} onOpenChange={vi.fn()} />);

    const player1Input = screen.getByLabelText('#1 の名前');
    const closeBtn = screen.getByRole('button', { name: '閉じる' });

    expect(screen.getByLabelText('途中参加の名前')).toBeDisabled();

    await user.clear(player1Input);
    await user.type(player1Input, '佐藤');
    expect(player1Input).toHaveFocus();

    const resetBtn = screen.getByRole('button', {
      name: '名前を初期状態に戻す',
    });

    fireEvent.click(resetBtn);

    expect(useSessionStore.getState().players[0]?.name).toBe('メンバー 1');
    expect(player1Input).toHaveValue('メンバー 1');
    expect(
      screen.queryByRole('button', { name: '名前を初期状態に戻す' }),
    ).not.toBeInTheDocument();
    expect(closeBtn).toHaveFocus();

    await user.click(player1Input);
    await user.tab();

    expect(player1Input).toHaveValue('メンバー 1');
    expect(useSessionStore.getState().players[0]?.name).toBe('メンバー 1');
  });

  it('falls back focus to the dialog container at MAX_PLAYERS when close button focus is unavailable', async () => {
    const user = userEvent.setup();

    while (useSessionStore.getState().players.length < MAX_PLAYERS) {
      useSessionStore.getState().addPlayer('');
    }

    render(<RosterSheet open={true} onOpenChange={vi.fn()} />);

    const player1Input = screen.getByLabelText('#1 の名前');
    const addInput = screen.getByLabelText('途中参加の名前');
    const closeBtn = screen.getByRole('button', { name: '閉じる' });
    const dialog = screen.getByRole('dialog');

    expect(addInput).toBeDisabled();

    await user.clear(player1Input);
    await user.type(player1Input, '佐藤');
    expect(player1Input).toHaveFocus();

    const addFocusSpy = vi.spyOn(addInput, 'focus');
    const closeFocusSpy = vi
      .spyOn(closeBtn, 'focus')
      .mockImplementation(() => undefined);

    fireEvent.click(
      screen.getByRole('button', { name: '名前を初期状態に戻す' }),
    );

    expect(addFocusSpy).not.toHaveBeenCalled();
    expect(closeFocusSpy).toHaveBeenCalledTimes(1);
    expect(useSessionStore.getState().players[0]?.name).toBe('メンバー 1');
    expect(player1Input).toHaveValue('メンバー 1');
    expect(
      screen.queryByRole('button', { name: '名前を初期状態に戻す' }),
    ).not.toBeInTheDocument();
    expect(dialog).toHaveFocus();

    await user.click(player1Input);
    await user.tab();

    expect(player1Input).toHaveValue('メンバー 1');
    expect(useSessionStore.getState().players[0]?.name).toBe('メンバー 1');
  });

  it('falls back to blurring active player name input when all focus targets fail', async () => {
    const user = userEvent.setup();
    render(<RosterSheet open={true} onOpenChange={vi.fn()} />);

    const player1Input = screen.getByLabelText('#1 の名前');
    const addInput = screen.getByLabelText('途中参加の名前');
    const closeBtn = screen.getByRole('button', { name: '閉じる' });
    const dialog = screen.getByRole('dialog');

    await user.clear(player1Input);
    await user.type(player1Input, '佐藤');
    expect(player1Input).toHaveFocus();

    const focusSpy = vi
      .spyOn(HTMLElement.prototype, 'focus')
      .mockImplementation(() => undefined);
    const blurSpy = vi.spyOn(player1Input, 'blur');

    fireEvent.click(
      screen.getByRole('button', { name: '名前を初期状態に戻す' }),
    );

    expect(focusSpy).toHaveBeenCalledTimes(3);
    expect(focusSpy.mock.instances).toEqual([addInput, closeBtn, dialog]);
    expect(blurSpy).toHaveBeenCalledTimes(1);
    expect(Math.max(...focusSpy.mock.invocationCallOrder)).toBeLessThan(
      blurSpy.mock.invocationCallOrder[0]!,
    );
    expect(player1Input).not.toHaveFocus();
    expect(useSessionStore.getState().players[0]?.name).toBe('メンバー 1');
    expect(player1Input).toHaveValue('メンバー 1');
    expect(
      screen.queryByRole('button', { name: '名前を初期状態に戻す' }),
    ).not.toBeInTheDocument();

    focusSpy.mockRestore();

    await user.click(player1Input);
    await user.tab();

    expect(player1Input).toHaveValue('メンバー 1');
    expect(useSessionStore.getState().players[0]?.name).toBe('メンバー 1');
  });

  it('resets multiple customized players simultaneously while focused input holds whitespace-only text', async () => {
    const user = userEvent.setup();
    useSessionStore.getState().updatePlayer('p1', { name: '佐藤' });
    useSessionStore.getState().updatePlayer('p2', { name: '鈴木' });

    render(<RosterSheet open={true} onOpenChange={vi.fn()} />);

    const player1Input = screen.getByLabelText('#1 の名前');
    const player2Input = screen.getByLabelText('#2 の名前');
    const addInput = screen.getByLabelText('途中参加の名前');

    await user.click(player1Input);
    fireEvent.change(player1Input, { target: { value: '   ' } });

    expect(player1Input).toHaveFocus();
    expect(player1Input).toHaveValue('   ');
    expect(player2Input).toHaveValue('鈴木');

    fireEvent.click(
      screen.getByRole('button', { name: '名前を初期状態に戻す' }),
    );

    expect(useSessionStore.getState().players[0]?.name).toBe('メンバー 1');
    expect(useSessionStore.getState().players[1]?.name).toBe('メンバー 2');
    expect(player1Input).toHaveValue('メンバー 1');
    expect(player2Input).toHaveValue('メンバー 2');
    expect(
      screen.queryByRole('button', { name: '名前を初期状態に戻す' }),
    ).not.toBeInTheDocument();
    expect(addInput).toHaveFocus();
  });

  it('resets multiple customized players simultaneously while another input is actively edited', async () => {
    const user = userEvent.setup();
    useSessionStore.getState().updatePlayer('p2', { name: '鈴木' });

    render(<RosterSheet open={true} onOpenChange={vi.fn()} />);

    const player1Input = screen.getByLabelText('#1 の名前');
    const player2Input = screen.getByLabelText('#2 の名前');
    const addInput = screen.getByLabelText('途中参加の名前');

    await user.clear(player1Input);
    await user.type(player1Input, '佐藤');
    expect(player1Input).toHaveFocus();
    expect(player2Input).toHaveValue('鈴木');

    fireEvent.click(
      screen.getByRole('button', { name: '名前を初期状態に戻す' }),
    );

    expect(useSessionStore.getState().players[0]?.name).toBe('メンバー 1');
    expect(useSessionStore.getState().players[1]?.name).toBe('メンバー 2');
    expect(player1Input).toHaveValue('メンバー 1');
    expect(player2Input).toHaveValue('メンバー 2');
    expect(
      screen.queryByRole('button', { name: '名前を初期状態に戻す' }),
    ).not.toBeInTheDocument();
    expect(addInput).toHaveFocus();
  });

  it('ignores Enter and Escape during IME composition and reverts character-by-character clearing to pre-edit name on blur', async () => {
    const user = userEvent.setup();
    const onOpenChange = vi.fn();
    useSessionStore.getState().updatePlayer('p1', { name: '佐藤 健太' });

    render(<RosterSheet open={true} onOpenChange={onOpenChange} />);

    const player1Input = screen.getByLabelText('#1 の名前');

    await user.click(player1Input);
    fireEvent.change(player1Input, { target: { value: 'さとう' } });

    // Enter and Escape while IME is composing (isComposing or keyCode 229) must be ignored
    fireEvent.keyDown(player1Input, {
      key: 'Enter',
      isComposing: true,
    });
    expect(player1Input).toHaveFocus();
    expect(player1Input).toHaveValue('さとう');

    fireEvent.keyDown(player1Input, {
      key: 'Escape',
      isComposing: true,
    });
    expect(player1Input).toHaveFocus();
    expect(player1Input).toHaveValue('さとう');
    expect(onOpenChange).not.toHaveBeenCalled();

    fireEvent.keyDown(player1Input, {
      key: 'Enter',
      keyCode: 229,
    });
    expect(player1Input).toHaveFocus();

    // Character-by-character deletion down to empty leaves a 1-char fragment in onChange,
    // which onBlur must revert back to preEditNameRef ('佐藤 健太')
    fireEvent.change(player1Input, { target: { value: 'さ' } });
    expect(useSessionStore.getState().players[0]?.name).toBe('さ');

    fireEvent.change(player1Input, { target: { value: '' } });
    expect(player1Input).toHaveValue('');

    fireEvent.blur(player1Input);

    expect(useSessionStore.getState().players[0]?.name).toBe('佐藤 健太');
    expect(player1Input).toHaveValue('佐藤 健太');
  });

  it('reverts a partial rename on Escape without dismissing RosterSheet, and dismisses on second Escape', async () => {
    const user = userEvent.setup();
    const onOpenChange = vi.fn();
    render(<RosterSheet open={true} onOpenChange={onOpenChange} />);

    const player1Input = screen.getByLabelText('#1 の名前');

    await user.clear(player1Input);
    await user.type(player1Input, '途中入力');

    expect(useSessionStore.getState().players[0]?.name).toBe('途中入力');
    expect(player1Input).toHaveValue('途中入力');

    await user.keyboard('{Escape}');

    expect(onOpenChange).not.toHaveBeenCalled();
    expect(player1Input).not.toHaveFocus();
    expect(player1Input).toHaveValue('メンバー 1');
    expect(useSessionStore.getState().players[0]?.name).toBe('メンバー 1');

    act(() => {
      player1Input.blur();
    });

    expect(player1Input).toHaveValue('メンバー 1');
    expect(useSessionStore.getState().players[0]?.name).toBe('メンバー 1');

    await user.clear(player1Input);
    await user.type(player1Input, '確定名前');
    await user.tab();

    expect(player1Input).toHaveValue('確定名前');
    expect(useSessionStore.getState().players[0]?.name).toBe('確定名前');

    // Pressing Escape when not editing a player name input dismisses the sheet normally
    await user.keyboard('{Escape}');
    expect(onOpenChange).toHaveBeenCalledWith(false);
  });

  it('supports empty quick-add, custom late-joiner with tier when balanceTiers is enabled, and disables at MAX_PLAYERS', async () => {
    const user = userEvent.setup();

    const initialRounds = useSessionStore.getState().rounds;

    for (let roundIdx = 0; roundIdx < 2; roundIdx += 1) {
      for (const match of initialRounds[roundIdx]?.matches ?? []) {
        useSessionStore
          .getState()
          .recordMatchScore(roundIdx, match.matchId, 21, 15);
      }
    }

    useSessionStore.getState().setRound(2);
    useSessionStore.getState().updateSetup({ balanceTiers: true });
    const lockedRound0 = useSessionStore.getState().rounds[0];

    render(<RosterSheet open={true} onOpenChange={vi.fn()} />);

    // Empty submit adds default-named next player (#9 -> メンバー 9)
    await user.click(screen.getByRole('button', { name: '+ 追加' }));

    expect(useSessionStore.getState().players).toHaveLength(9);
    expect(useSessionStore.getState().players[8]?.name).toBe('メンバー 9');
    expect(screen.getByText('参加中 9名 / 全9名')).toBeInTheDocument();

    // Custom late-joiner with tier A
    const addInput = screen.getByLabelText('途中参加の名前');
    expect(screen.getByRole('group', { name: 'ランク' })).toBeInTheDocument();
    const tierAButton = screen.getByRole('button', { name: 'ランク A' });

    await user.click(tierAButton);
    await user.type(addInput, '途中 太郎');
    await user.click(screen.getByRole('button', { name: '+ 追加' }));

    const afterAdd = useSessionStore.getState();
    const lateJoiner = afterAdd.players.find((p) => p.name === '途中 太郎');

    expect(afterAdd.players).toHaveLength(10);
    expect(lateJoiner).toBeDefined();
    expect(lateJoiner?.tier).toBe('A');
    expect(lateJoiner?.joinedAtRound).toBe(2);
    expect(lateJoiner?.gamesOffset).toBe(2);
    expect(afterAdd.rounds[0]).toEqual(lockedRound0);
    expect(screen.getByText('参加中 10名 / 全10名')).toBeInTheDocument();

    act(() => {
      while (useSessionStore.getState().players.length < MAX_PLAYERS) {
        useSessionStore.getState().addPlayer('');
      }
    });

    expect(
      screen.getByText(`最大人数（${MAX_PLAYERS}名）に達しています`),
    ).toBeInTheDocument();
    expect(screen.getByLabelText('途中参加の名前')).toBeDisabled();
    expect(screen.getByRole('button', { name: '+ 追加' })).toBeDisabled();
  });

  it('toggles active/break pill button, updating active count and future unscored rounds', async () => {
    const user = userEvent.setup();

    const firstRound = useSessionStore.getState().rounds[0];

    for (const match of firstRound?.matches ?? []) {
      useSessionStore.getState().recordMatchScore(0, match.matchId, 21, 14);
    }

    const lockedRound0 = useSessionStore.getState().rounds[0];

    render(<RosterSheet open={true} onOpenChange={vi.fn()} />);

    const toggleButton = screen.getByRole('button', {
      name: '参加中：メンバー 2を休憩中にする',
    });

    await user.click(toggleButton);

    const stateAfterPause = useSessionStore.getState();

    expect(stateAfterPause.players.find((p) => p.id === 'p2')?.active).toBe(
      false,
    );
    expect(stateAfterPause.rounds[0]).toEqual(lockedRound0);
    expect(screen.getByText('参加中 7名 / 全8名')).toBeInTheDocument();
    expect(screen.getByText('休憩中')).toBeInTheDocument();

    for (const round of stateAfterPause.rounds.slice(1)) {
      const playingIds = round.matches.flatMap((m) => [
        ...m.teamA.playerIds,
        ...m.teamB.playerIds,
      ]);

      expect(playingIds).not.toContain('p2');
    }

    const resumeButton = screen.getByRole('button', {
      name: '休憩中：メンバー 2を参加中に戻す',
    });

    await user.click(resumeButton);

    expect(
      useSessionStore.getState().players.find((p) => p.id === 'p2')?.active,
    ).toBe(true);
    expect(screen.getByText('参加中 8名 / 全8名')).toBeInTheDocument();
  });

  it('hides A/B/C tier buttons when balanceTiers is false and shows/updates them when balanceTiers is true', async () => {
    const user = userEvent.setup();
    render(<RosterSheet open={true} onOpenChange={vi.fn()} />);

    expect(
      screen.queryByRole('button', { name: 'メンバー 1のランク A' }),
    ).not.toBeInTheDocument();

    act(() => {
      useSessionStore.getState().updateSetup({ balanceTiers: true });
    });

    expect(
      screen.getByRole('group', { name: 'メンバー 1のランク' }),
    ).toBeInTheDocument();

    const tierAButton = screen.getByRole('button', {
      name: 'メンバー 1のランク A',
    });

    await user.click(tierAButton);

    expect(useSessionStore.getState().players[0]?.tier).toBe('A');
    expect(tierAButton).toHaveAttribute('aria-pressed', 'true');

    const tierCButton = screen.getByRole('button', {
      name: 'メンバー 1のランク C',
    });

    await user.click(tierCButton);

    expect(useSessionStore.getState().players[0]?.tier).toBe('C');
    expect(tierCButton).toHaveAttribute('aria-pressed', 'true');
    expect(tierAButton).toHaveAttribute('aria-pressed', 'false');
  });

  it('removes a player while preserving scored rounds and calls onOpenChange when closing', async () => {
    const user = userEvent.setup();
    const onOpenChange = vi.fn();

    const firstRound = useSessionStore.getState().rounds[0];

    for (const match of firstRound?.matches ?? []) {
      useSessionStore.getState().recordMatchScore(0, match.matchId, 21, 18);
    }

    const lockedRound0 = useSessionStore.getState().rounds[0];

    render(<RosterSheet open={true} onOpenChange={onOpenChange} />);

    await user.click(
      screen.getByRole('button', {
        name: 'メンバー 3を削除',
      }),
    );

    const stateAfterRemove = useSessionStore.getState();

    expect(stateAfterRemove.players).toHaveLength(7);
    expect(stateAfterRemove.players.some((p) => p.id === 'p3')).toBe(false);
    expect(stateAfterRemove.rounds[0]).toEqual(lockedRound0);
    expect(screen.getByText('参加中 7名 / 全7名')).toBeInTheDocument();
    expect(screen.queryByLabelText('#3 の名前')).not.toBeInTheDocument();

    for (const round of stateAfterRemove.rounds.slice(1)) {
      const playingIds = round.matches.flatMap((m) => [
        ...m.teamA.playerIds,
        ...m.teamB.playerIds,
      ]);

      expect(playingIds).not.toContain('p3');
    }

    await user.click(screen.getByRole('button', { name: '閉じる' }));

    expect(onOpenChange).toHaveBeenCalledWith(false);
  });

  it('flushes active player name input onBlur before closing RosterSheet when cleared to empty without prior blur', async () => {
    const user = userEvent.setup();
    useSessionStore.getState().updatePlayer('p1', { name: '佐藤' });

    let nameAtClose: string | undefined;
    const onOpenChange = vi.fn((nextOpen: boolean) => {
      if (!nextOpen) {
        nameAtClose = useSessionStore.getState().players[0]?.name;
      }
    });

    render(<ControlledRosterSheet onOpenChange={onOpenChange} />);

    const triggerBtn = screen.getByRole('button', { name: 'メンバー' });

    await user.click(triggerBtn);

    const player1Input = screen.getByLabelText('#1 の名前');

    await user.click(player1Input);
    fireEvent.change(player1Input, { target: { value: '佐' } });
    expect(useSessionStore.getState().players[0]?.name).toBe('佐');

    fireEvent.change(player1Input, { target: { value: '' } });
    expect(player1Input).toHaveFocus();
    expect(player1Input).toHaveValue('');
    expect(useSessionStore.getState().players[0]?.name).toBe('佐');

    fireEvent.click(screen.getByRole('button', { name: '閉じる' }));

    expect(onOpenChange).toHaveBeenCalledWith(false);
    expect(nameAtClose).toBe('佐藤');
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    expect(useSessionStore.getState().players[0]?.name).toBe('佐藤');
    await waitFor(() => {
      expect(triggerBtn).toHaveFocus();
    });
  });

  it('flushes active player name input onBlur before closing RosterSheet when cleared to whitespace-only without prior blur', async () => {
    const user = userEvent.setup();
    useSessionStore.getState().updatePlayer('p1', { name: '佐藤' });
    const onOpenChange = vi.fn();

    render(
      <ControlledRosterSheet initialOpen={true} onOpenChange={onOpenChange} />,
    );

    const player1Input = screen.getByLabelText('#1 の名前');

    await user.click(player1Input);
    fireEvent.change(player1Input, { target: { value: '佐' } });
    expect(useSessionStore.getState().players[0]?.name).toBe('佐');

    fireEvent.change(player1Input, { target: { value: '   ' } });
    expect(player1Input).toHaveFocus();
    expect(player1Input).toHaveValue('   ');

    fireEvent.click(screen.getByRole('button', { name: '閉じる' }));

    expect(onOpenChange).toHaveBeenCalledWith(false);
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    expect(useSessionStore.getState().players[0]?.name).toBe('佐藤');
    await waitFor(() => {
      expect(screen.getByRole('button', { name: 'メンバー' })).toHaveFocus();
    });
  });

  it('preserves valid non-empty player name edits when closing RosterSheet without prior blur', async () => {
    const user = userEvent.setup();
    useSessionStore.getState().updatePlayer('p1', { name: '佐藤' });
    const onOpenChange = vi.fn();

    render(
      <ControlledRosterSheet initialOpen={true} onOpenChange={onOpenChange} />,
    );

    const player1Input = screen.getByLabelText('#1 の名前');

    await user.click(player1Input);
    fireEvent.change(player1Input, { target: { value: '  鈴木  ' } });
    expect(player1Input).toHaveFocus();

    fireEvent.click(screen.getByRole('button', { name: '閉じる' }));

    expect(onOpenChange).toHaveBeenCalledWith(false);
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    expect(useSessionStore.getState().players[0]?.name).toBe('鈴木');
    await waitFor(() => {
      expect(screen.getByRole('button', { name: 'メンバー' })).toHaveFocus();
    });
  });

  it('flushes active player name input onBlur before dismissing RosterSheet via overlay interaction without prior blur', async () => {
    const user = userEvent.setup({ delay: null });
    useSessionStore.getState().updatePlayer('p1', { name: '佐藤' });

    let nameAtClose: string | undefined;
    const onOpenChange = vi.fn((nextOpen: boolean) => {
      if (!nextOpen) {
        nameAtClose = useSessionStore.getState().players[0]?.name;
      }
    });

    render(<ControlledRosterSheet onOpenChange={onOpenChange} />);

    const triggerBtn = screen.getByRole('button', { name: 'メンバー' });

    await user.click(triggerBtn);

    const player1Input = screen.getByLabelText('#1 の名前');

    await user.click(player1Input);
    fireEvent.change(player1Input, { target: { value: '佐' } });
    expect(useSessionStore.getState().players[0]?.name).toBe('佐');

    fireEvent.change(player1Input, { target: { value: '   ' } });
    expect(player1Input).toHaveFocus();
    expect(player1Input).toHaveValue('   ');
    expect(useSessionStore.getState().players[0]?.name).toBe('佐');

    const dialog = screen.getByRole('dialog');
    // BottomSheet renders Dialog.Overlay immediately preceding Dialog.Content
    // inside Dialog.Portal, confirmed by data-state="open".
    const overlay = dialog.previousElementSibling;

    expect(overlay).toBeInstanceOf(HTMLElement);
    expect(overlay).toHaveAttribute('data-state', 'open');

    if (!(overlay instanceof HTMLElement)) {
      throw new Error('Expected BottomSheet overlay element');
    }

    // @radix-ui/react-dismissable-layer registers its document pointerdown
    // listener inside setTimeout(..., 0) on mount; flush a macrotask tick
    // explicitly so this test does not depend on userEvent's default delay.
    await act(async () => {
      await new Promise<void>((resolve) => {
        window.setTimeout(resolve, 0);
      });
    });

    fireEvent.pointerDown(overlay, { button: 0 });
    expect(player1Input).toHaveFocus();

    fireEvent.click(overlay);

    await waitFor(() => {
      expect(onOpenChange).toHaveBeenCalledWith(false);
      expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
      expect(triggerBtn).toHaveFocus();
    });

    expect(nameAtClose).toBe('佐藤');
    expect(useSessionStore.getState().players[0]?.name).toBe('佐藤');
  });
});
