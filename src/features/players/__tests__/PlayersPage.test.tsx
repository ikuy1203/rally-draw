import { act, cleanup, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { MAX_PLAYERS } from '@/domain';
import {
  createInitialSessionState,
  getTranslations,
  useSessionStore,
} from '@/state';
import { PlayersPage } from '../PlayersPage';

describe('PlayersPage', () => {
  beforeEach(() => {
    localStorage.clear();
    useSessionStore.setState({
      ...createInitialSessionState(),
    });
  });

  afterEach(() => {
    cleanup();
  });

  it('renders a single h1, active summary, and player records', () => {
    const t = getTranslations('ja');
    render(<PlayersPage />);

    const headings = screen.getAllByRole('heading', { level: 1 });

    expect(headings).toHaveLength(1);
    expect(headings[0]).toHaveTextContent(t.players.title);
    expect(screen.getByText(t.players.formatSummary(8, 8))).toBeInTheDocument();
    expect(screen.getByText(t.players.lateJoinHint)).toBeInTheDocument();
    expect(
      screen.getAllByText(t.players.formatPlayerRecord(10, 0)),
    ).toHaveLength(8);
  });

  it('renames a player in the store and supports resetting all names', async () => {
    const user = userEvent.setup();
    const t = getTranslations('ja');
    render(<PlayersPage />);

    const player1Input = screen.getByLabelText(
      t.players.formatNameInputLabel(1),
    );

    await user.clear(player1Input);
    await user.type(player1Input, '佐藤 健太');

    expect(useSessionStore.getState().players[0]?.name).toBe('佐藤 健太');
    expect(player1Input).toHaveValue('佐藤 健太');

    await user.click(
      screen.getByRole('button', { name: t.players.resetNamesButton }),
    );

    expect(useSessionStore.getState().players[0]?.name).toBe('Player 1');
    expect(player1Input).toHaveValue('Player 1');
  });

  it('reverts a partial rename on Escape without re-applying stale text on blur', async () => {
    const user = userEvent.setup();
    const t = getTranslations('ja');
    render(<PlayersPage />);

    const player1Input = screen.getByLabelText(
      t.players.formatNameInputLabel(1),
    );

    await user.clear(player1Input);
    await user.type(player1Input, '途中入力');

    expect(useSessionStore.getState().players[0]?.name).toBe('途中入力');
    expect(player1Input).toHaveValue('途中入力');

    await user.keyboard('{Escape}');

    expect(player1Input).not.toHaveFocus();
    expect(player1Input).toHaveValue('Player 1');
    expect(useSessionStore.getState().players[0]?.name).toBe('Player 1');

    act(() => {
      player1Input.blur();
    });

    expect(player1Input).toHaveValue('Player 1');
    expect(useSessionStore.getState().players[0]?.name).toBe('Player 1');

    await user.clear(player1Input);
    await user.type(player1Input, '確定名前');
    await user.tab();

    expect(player1Input).toHaveValue('確定名前');
    expect(useSessionStore.getState().players[0]?.name).toBe('確定名前');
  });

  it('adds a late-joining player with fair gamesOffset and disables at MAX_PLAYERS', async () => {
    const user = userEvent.setup();
    const t = getTranslations('ja');

    const initialRounds = useSessionStore.getState().rounds;

    for (let roundIdx = 0; roundIdx < 2; roundIdx += 1) {
      for (const match of initialRounds[roundIdx]?.matches ?? []) {
        useSessionStore
          .getState()
          .recordMatchScore(roundIdx, match.matchId, 21, 15);
      }
    }

    useSessionStore.getState().setRound(2);
    const lockedRound0 = useSessionStore.getState().rounds[0];

    render(<PlayersPage />);

    const addInput = screen.getByLabelText(t.players.addInputLabel);
    const addFormGroup = screen.getByRole('group', {
      name: t.players.tierLabel,
    });
    const tierAButton = addFormGroup.querySelector('button');

    expect(tierAButton).not.toBeNull();

    if (tierAButton) {
      await user.click(tierAButton);
    }

    await user.type(addInput, '途中 太郎');
    await user.click(screen.getByRole('button', { name: t.players.addButton }));

    const afterAdd = useSessionStore.getState();
    const lateJoiner = afterAdd.players.find((p) => p.name === '途中 太郎');

    expect(afterAdd.players).toHaveLength(9);
    expect(lateJoiner).toBeDefined();
    expect(lateJoiner?.tier).toBe('A');
    expect(lateJoiner?.joinedAtRound).toBe(2);
    expect(lateJoiner?.gamesOffset).toBe(2);
    expect(afterAdd.rounds[0]).toEqual(lockedRound0);
    expect(screen.getByText(t.players.formatSummary(9, 9))).toBeInTheDocument();

    act(() => {
      while (useSessionStore.getState().players.length < MAX_PLAYERS) {
        useSessionStore.getState().addPlayer('追加メンバー');
      }
    });

    expect(screen.getByText(t.players.maxPlayersReached)).toBeInTheDocument();
    expect(screen.getByLabelText(t.players.addInputLabel)).toBeDisabled();
    expect(
      screen.getByRole('button', { name: t.players.addButton }),
    ).toBeDisabled();
  });

  it('toggles Active/Break switch, updating active count and future unscored rounds', async () => {
    const user = userEvent.setup();
    const t = getTranslations('ja');

    const firstRound = useSessionStore.getState().rounds[0];

    for (const match of firstRound?.matches ?? []) {
      useSessionStore.getState().recordMatchScore(0, match.matchId, 21, 14);
    }

    const lockedRound0 = useSessionStore.getState().rounds[0];

    render(<PlayersPage />);

    const toggleSwitch = screen.getByRole('switch', {
      name: t.players.formatToggleStatusAria('Player 2', true),
    });

    await user.click(toggleSwitch);

    const stateAfterPause = useSessionStore.getState();

    expect(stateAfterPause.players.find((p) => p.id === 'p2')?.active).toBe(
      false,
    );
    expect(stateAfterPause.rounds[0]).toEqual(lockedRound0);
    expect(screen.getByText(t.players.formatSummary(7, 8))).toBeInTheDocument();
    expect(screen.getByText(t.players.statusBreak)).toBeInTheDocument();

    for (const round of stateAfterPause.rounds.slice(1)) {
      const playingIds = round.matches.flatMap((m) => [
        ...m.teamA.playerIds,
        ...m.teamB.playerIds,
      ]);

      expect(playingIds).not.toContain('p2');
    }

    const resumeSwitch = screen.getByRole('switch', {
      name: t.players.formatToggleStatusAria('Player 2', false),
    });

    await user.click(resumeSwitch);

    expect(
      useSessionStore.getState().players.find((p) => p.id === 'p2')?.active,
    ).toBe(true);
    expect(screen.getByText(t.players.formatSummary(8, 8))).toBeInTheDocument();
  });

  it('updates player skill tier across A, B, and C', async () => {
    const user = userEvent.setup();
    const t = getTranslations('ja');
    render(<PlayersPage />);

    const tierAButton = screen.getByRole('button', {
      name: t.players.formatTierAriaLabel('Player 1', 'A'),
    });

    await user.click(tierAButton);

    expect(useSessionStore.getState().players[0]?.tier).toBe('A');
    expect(tierAButton).toHaveAttribute('aria-pressed', 'true');

    const tierCButton = screen.getByRole('button', {
      name: t.players.formatTierAriaLabel('Player 1', 'C'),
    });

    await user.click(tierCButton);

    expect(useSessionStore.getState().players[0]?.tier).toBe('C');
    expect(tierCButton).toHaveAttribute('aria-pressed', 'true');
    expect(tierAButton).toHaveAttribute('aria-pressed', 'false');
  });

  it('removes a player while preserving scored rounds and updating the roster', async () => {
    const user = userEvent.setup();
    const t = getTranslations('ja');

    const firstRound = useSessionStore.getState().rounds[0];

    for (const match of firstRound?.matches ?? []) {
      useSessionStore.getState().recordMatchScore(0, match.matchId, 21, 18);
    }

    const lockedRound0 = useSessionStore.getState().rounds[0];

    render(<PlayersPage />);

    await user.click(
      screen.getByRole('button', {
        name: t.players.formatRemovePlayerAria('Player 3'),
      }),
    );

    const stateAfterRemove = useSessionStore.getState();

    expect(stateAfterRemove.players).toHaveLength(7);
    expect(stateAfterRemove.players.some((p) => p.id === 'p3')).toBe(false);
    expect(stateAfterRemove.rounds[0]).toEqual(lockedRound0);
    expect(screen.getByText(t.players.formatSummary(7, 7))).toBeInTheDocument();
    expect(
      screen.queryByLabelText(t.players.formatNameInputLabel(3)),
    ).not.toBeInTheDocument();

    for (const round of stateAfterRemove.rounds.slice(1)) {
      const playingIds = round.matches.flatMap((m) => [
        ...m.teamA.playerIds,
        ...m.teamB.playerIds,
      ]);

      expect(playingIds).not.toContain('p3');
    }
  });

  it('renders complete English copy when locale is switched to en', () => {
    useSessionStore.getState().setLocale('en');
    const t = getTranslations('en');
    render(<PlayersPage />);

    expect(
      screen.getByRole('heading', { level: 1, name: t.players.title }),
    ).toBeInTheDocument();
    expect(screen.getByText(t.players.formatSummary(8, 8))).toBeInTheDocument();
    expect(
      screen.getByRole('button', { name: t.players.resetNamesButton }),
    ).toBeInTheDocument();
  });
});
