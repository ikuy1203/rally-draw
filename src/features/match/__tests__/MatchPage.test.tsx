import { MemoryRouter, Route, Routes } from 'react-router';
import {
  act,
  cleanup,
  render,
  screen,
  waitFor,
  within,
} from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { unlockTimerAudio } from '@/shared/lib/timerAudio';
import {
  createInitialSessionState,
  MAX_TARGET_ROUNDS,
  useSessionStore,
} from '@/state';
import { MatchPage } from '../MatchPage';

vi.mock('@/shared/lib/timerAudio', () => ({
  unlockTimerAudio: vi.fn(),
}));

function renderMatchPage() {
  return render(
    <MemoryRouter initialEntries={['/match']}>
      <Routes>
        <Route
          path="/"
          element={<div data-testid="setup-route">Setup Route</div>}
        />
        <Route path="/match" element={<MatchPage />} />
      </Routes>
    </MemoryRouter>,
  );
}

describe('MatchPage', () => {
  afterEach(() => {
    cleanup();
  });

  beforeEach(() => {
    vi.clearAllMocks();
    localStorage.clear();
    useSessionStore.setState({
      ...createInitialSessionState(),
    });
  });

  it('renders slim sticky top bar, formatted Japanese court names, and hides tier badges unless balanceTiers is enabled', () => {
    useSessionStore.getState().updateSetup({
      playerCount: 8,
      courtCount: 2,
      targetRounds: 4,
      balanceTiers: false,
    });
    useSessionStore.getState().updatePlayer('p1', { name: '佐藤', tier: 'A' });

    const view = renderMatchPage();

    expect(screen.getByRole('link', { name: /条件設定/ })).toHaveAttribute(
      'href',
      '/',
    );
    expect(screen.getByTestId('header-active-summary')).toHaveTextContent(
      '8名・2面',
    );
    expect(
      screen.getByRole('button', { name: 'メンバー' }),
    ).toBeInTheDocument();
    expect(
      screen.getByRole('button', { name: 'メニュー' }),
    ).toBeInTheDocument();

    const headings = screen.getAllByRole('heading', { level: 1 });

    expect(headings).toHaveLength(1);
    expect(headings[0]).toHaveTextContent('第 1 試合');

    expect(screen.getByText('第1コート')).toBeInTheDocument();
    expect(screen.getByText('第2コート')).toBeInTheDocument();
    expect(screen.queryByText('第3コート')).not.toBeInTheDocument();
    expect(screen.queryByText('TEAM A')).not.toBeInTheDocument();
    expect(screen.queryByText('ダブルス')).not.toBeInTheDocument();

    const courtC1 = screen.getByRole('article', { name: '第1コート' });

    expect(
      within(courtC1).getByRole('group', { name: '上段' }),
    ).toBeInTheDocument();
    expect(
      within(courtC1).getByRole('group', { name: '下段' }),
    ).toBeInTheDocument();
    const vsLabel = within(courtC1).getByText('VS');
    expect(vsLabel).not.toHaveAttribute('aria-hidden');
    expect(vsLabel.parentElement).not.toHaveAttribute('aria-hidden');

    // Tier badge 'A' should be hidden when balanceTiers is false
    const satoBtn = screen.getByRole('button', { name: /#1 佐藤/ });

    expect(within(satoBtn).queryByText('A')).not.toBeInTheDocument();

    view.unmount();

    // Enable balanceTiers -> tier badge 'A' becomes visible
    useSessionStore.getState().updateSetup({ balanceTiers: true });
    renderMatchPage();

    const satoBtnWithTier = screen.getByRole('button', { name: /#1 佐藤/ });

    expect(within(satoBtnWithTier).getByText('A')).toBeInTheDocument();
  });

  it('lists resting players in WaitingQueueCard without 1-streak clutter and restores focus to opener or header fallback when RosterSheet closes', async () => {
    const user = userEvent.setup();

    useSessionStore.getState().updateSetup({
      playerCount: 5,
      courtCount: 1,
      targetRounds: 5,
    });

    const state = useSessionStore.getState();
    const round0 = state.rounds[0];

    if (!round0) {
      throw new Error('Expected round 0 to exist');
    }

    expect(round0.restingPlayerIds).toHaveLength(1);

    renderMatchPage();

    const queueHeading = screen.getByRole('heading', {
      name: '待機中・1名',
    });
    const queueSection = queueHeading.closest('section');

    expect(queueSection).not.toBeNull();

    if (!queueSection) {
      throw new Error('Expected waiting queue section');
    }

    expect(within(queueSection).getAllByText('(0試合)')).toHaveLength(1);
    expect(within(queueSection).queryByText('1連続休')).not.toBeInTheDocument();
    expect(
      within(queueSection).getByRole('button', {
        name: /^#\d+ \(0試合\) メンバー \d+$/,
      }),
    ).toBeInTheDocument();

    const queueRosterBtn = within(queueSection).getByRole('button', {
      name: '+ 途中参加・休憩調整',
    });

    await user.click(queueRosterBtn);
    expect(screen.getByRole('dialog')).toBeInTheDocument();

    // Closing while board remains populated restores focus to the waiting-queue opener
    await user.keyboard('{Escape}');
    await waitFor(() => {
      expect(queueRosterBtn).toHaveFocus();
    });

    // Pausing enough players to empty the board unmounts WaitingQueueCard -> falls back to header メンバー button
    await user.click(queueRosterBtn);
    const dialog = screen.getByRole('dialog');

    await user.click(
      within(dialog).getByRole('button', {
        name: '参加中：メンバー 1を休憩中にする',
      }),
    );
    await user.click(
      within(dialog).getByRole('button', {
        name: '参加中：メンバー 2を休憩中にする',
      }),
    );
    await user.keyboard('{Escape}');

    await waitFor(() => {
      expect(screen.getByRole('button', { name: 'メンバー' })).toHaveFocus();
    });
  });

  it('navigates rounds, toggles round picker button group with keyboard support, and prevents Enter on 次の試合 from triggering +5試合追加', async () => {
    const user = userEvent.setup();

    useSessionStore.getState().updateSetup({
      playerCount: 4,
      courtCount: 1,
      targetRounds: 3,
    });

    renderMatchPage();

    const prevButton = screen.getByRole('button', { name: '前の試合' });
    const nextButton = screen.getByRole('button', { name: '次の試合' });

    expect(prevButton).toBeDisabled();
    expect(nextButton).toBeEnabled();

    // Open direct round picker by clicking the center round heading button
    const roundToggleBtn = screen.getByRole('button', {
      name: /第 1 試合/,
    });

    expect(roundToggleBtn).toHaveAttribute('aria-expanded', 'false');
    await user.click(roundToggleBtn);
    expect(roundToggleBtn).toHaveAttribute('aria-expanded', 'true');

    const picker = screen.getByRole('group', { name: '試合番号一覧' });
    const roundBtns = within(picker).getAllByRole('button');

    expect(roundBtns).toHaveLength(3);
    expect(roundBtns[0]).toHaveAttribute('aria-pressed', 'true');
    expect(roundBtns[1]).toHaveAttribute('aria-pressed', 'false');

    roundBtns[0]?.focus();
    await user.keyboard('{ArrowRight}');
    expect(roundBtns[1]).toHaveAttribute('aria-pressed', 'true');
    expect(
      screen.getByRole('heading', { level: 1, name: /第 2 試合/ }),
    ).toBeInTheDocument();

    await user.keyboard('{End}');
    expect(roundBtns[2]).toHaveAttribute('aria-pressed', 'true');
    const finalRoundBadge = screen.getByText('最終試合');
    expect(finalRoundBadge).toBeInTheDocument();
    expect(finalRoundBadge).not.toHaveAttribute('role');

    // Recorded scores are reflected in round-picker button aria-labels
    const round0Match = useSessionStore.getState().rounds[0]?.matches[0];

    if (!round0Match) {
      throw new Error('Expected round 0 match');
    }

    act(() => {
      useSessionStore
        .getState()
        .recordMatchScore(0, round0Match.matchId, 21, 17);
    });
    expect(
      within(picker).getByRole('button', { name: '第1試合（記録済）' }),
    ).toBeInTheDocument();
    expect(
      within(picker).getByRole('button', { name: '第2試合' }),
    ).toBeInTheDocument();

    // Close picker by activating a round button -> focus returns to round toggle button
    roundBtns[1]?.focus();
    await user.keyboard('{Enter}');
    expect(
      screen.queryByRole('group', { name: '試合番号一覧' }),
    ).not.toBeInTheDocument();
    expect(roundToggleBtn).toHaveFocus();
    expect(
      screen.getByRole('heading', { level: 1, name: /第 2 試合/ }),
    ).toBeInTheDocument();

    // Keyboard Enter on 次の試合 from Round 2 -> Round 3 moves focus to round toggle, NOT +5試合追加
    const round2NextBtn = screen.getByRole('button', { name: '次の試合' });
    round2NextBtn.focus();
    await user.keyboard('{Enter}');
    expect(screen.getByText('最終試合')).toBeInTheDocument();

    const quickExtendBtn = screen.getByRole('button', { name: '+5試合追加' });
    expect(quickExtendBtn).not.toHaveFocus();
    expect(roundToggleBtn).toHaveFocus();

    // Pressing Enter again toggles the round picker instead of extending rounds
    await user.keyboard('{Enter}');
    expect(useSessionStore.getState().rounds).toHaveLength(3);
    expect(
      screen.getByRole('group', { name: '試合番号一覧' }),
    ).toBeInTheDocument();

    await user.click(quickExtendBtn);
    expect(useSessionStore.getState().rounds).toHaveLength(8);

    // At MAX_TARGET_ROUNDS on final round, next button is disabled
    act(() => {
      useSessionStore.getState().updateSetup({
        targetRounds: MAX_TARGET_ROUNDS,
      });
      useSessionStore.getState().setRound(MAX_TARGET_ROUNDS - 1);
    });

    expect(screen.getByRole('button', { name: '次の試合' })).toBeDisabled();
  });

  it('hides timer bar by default, shows slim timer bar when enabled, and moves focus to menu trigger on hide', async () => {
    const user = userEvent.setup();

    renderMatchPage();

    expect(screen.queryByTestId('timer-display')).not.toBeInTheDocument();

    // Enable timer from overflow menu
    await user.click(screen.getByRole('button', { name: 'メニュー' }));
    await user.click(
      screen.getByRole('button', { name: '試合タイマーを表示' }),
    );

    expect(useSessionStore.getState().timerEnabled).toBe(true);
    expect(screen.getByTestId('timer-display')).toHaveTextContent('10:00');

    await user.click(screen.getByRole('button', { name: '開始' }));
    expect(unlockTimerAudio).toHaveBeenCalledTimes(1);
    expect(useSessionStore.getState().timerRunning).toBe(true);

    await user.click(screen.getByRole('button', { name: '一時停止' }));
    expect(useSessionStore.getState().timerRunning).toBe(false);

    act(() => {
      useSessionStore.getState().resetTimer(0);
    });

    expect(screen.getByTestId('timer-display')).toHaveTextContent('00:00');
    expect(screen.getByRole('alert')).toHaveTextContent('時間終了');

    await user.click(screen.getByRole('button', { name: 'リセット' }));
    expect(screen.getByTestId('timer-display')).toHaveTextContent('10:00');

    // Hide timer via inline close button -> focus moves to メニュー trigger
    await user.click(screen.getByRole('button', { name: 'タイマーを隠す' }));
    expect(useSessionStore.getState().timerEnabled).toBe(false);
    expect(screen.queryByTestId('timer-display')).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'メニュー' })).toHaveFocus();
  });

  it('toggles player highlight and keeps visible phrase intact at start of dismiss chip accessible name', async () => {
    const user = userEvent.setup();

    useSessionStore.getState().updateSetup({
      playerCount: 8,
      courtCount: 2,
      targetRounds: 4,
    });
    useSessionStore.getState().updatePlayer('p1', { name: '佐藤' });

    renderMatchPage();

    expect(
      screen.queryByRole('button', { name: /ハイライトを解除/ }),
    ).not.toBeInTheDocument();

    const playerBtn = screen.getByRole('button', { name: /^#1 佐藤/ });

    expect(playerBtn).toHaveAttribute('aria-pressed', 'false');
    expect(playerBtn).toHaveAttribute('data-highlighted', 'false');

    await user.click(playerBtn);

    expect(playerBtn).toHaveAttribute('aria-pressed', 'true');
    expect(playerBtn).toHaveAttribute('data-highlighted', 'true');

    const clearBtn = screen.getByRole('button', {
      name: '#1 佐藤 のハイライトを解除',
    });
    expect(clearBtn).toHaveClass('min-w-0', 'max-w-full');

    await user.click(clearBtn);

    expect(playerBtn).toHaveAttribute('aria-pressed', 'false');
    expect(
      screen.queryByRole('button', { name: /ハイライトを解除/ }),
    ).not.toBeInTheDocument();

    // Default-named player keeps "#2 のハイライトを解除" unbroken at start of aria-label
    const defaultPlayerBtn = screen.getByRole('button', {
      name: /^#2 \d+試合 メンバー 2$/,
    });

    await user.click(defaultPlayerBtn);
    const defaultClearBtn = screen.getByRole('button', {
      name: '#2 のハイライトを解除（メンバー 2）',
    });
    expect(defaultClearBtn).toHaveTextContent('#2 のハイライトを解除');
    await user.click(defaultClearBtn);

    // Deleted historical player on a locked/scored round still shows "p4 のハイライトを解除" and clears highlight
    const round0Match = useSessionStore.getState().rounds[0]?.matches[0];

    if (!round0Match) {
      throw new Error('Expected round 0 match');
    }

    act(() => {
      useSessionStore
        .getState()
        .recordMatchScore(0, round0Match.matchId, 21, 15);
      useSessionStore.getState().removePlayer('p4');
    });

    const deletedPlayerBtn = screen.getByRole('button', {
      name: 'p4 1試合',
    });

    await user.click(deletedPlayerBtn);
    expect(useSessionStore.getState().highlightedPlayerId).toBe('p4');
    expect(deletedPlayerBtn).toHaveAttribute('aria-pressed', 'true');

    const deletedClearBtn = screen.getByRole('button', {
      name: 'p4 のハイライトを解除',
    });
    expect(deletedClearBtn).toHaveTextContent('p4 のハイライトを解除');

    await user.click(deletedClearBtn);
    expect(useSessionStore.getState().highlightedPlayerId).toBeNull();
    expect(deletedPlayerBtn).toHaveAttribute('aria-pressed', 'false');
    expect(
      screen.queryByRole('button', { name: /ハイライトを解除/ }),
    ).not.toBeInTheDocument();
  });

  it('records, updates, and clears match scores through ScoreEntryModal and clears stale modal on round change', async () => {
    const user = userEvent.setup();

    useSessionStore.getState().updateSetup({
      playerCount: 4,
      courtCount: 1,
      targetRounds: 3,
    });

    renderMatchPage();

    // Changing rounds while ScoreEntryModal is open clears editingMatch so returning to Round 1 does not resurrect it
    await user.click(
      screen.getByRole('button', { name: '第1コート スコア入力' }),
    );
    expect(screen.getByRole('dialog')).toBeInTheDocument();

    act(() => {
      useSessionStore.getState().setRound(1);
    });
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();

    act(() => {
      useSessionStore.getState().setRound(0);
    });
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();

    await user.click(
      screen.getByRole('button', { name: '第1コート スコア入力' }),
    );

    const dialog = screen.getByRole('dialog');

    expect(dialog).toBeInTheDocument();

    const teamAInput = within(dialog).getByRole('spinbutton', { name: '上段' });
    const teamBInput = within(dialog).getByRole('spinbutton', { name: '下段' });

    await user.clear(teamAInput);
    await user.type(teamAInput, '21');
    await user.clear(teamBInput);
    await user.type(teamBInput, '18');

    await user.click(within(dialog).getByRole('button', { name: /保存/ }));

    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    expect(screen.getByTestId('court-score-C1')).toHaveTextContent('21 - 18');

    const editButton = screen.getByRole('button', {
      name: '21 - 18（第1コート スコア編集）',
    });

    await user.click(editButton);

    const editDialog = screen.getByRole('dialog');

    await user.click(within(editDialog).getByRole('button', { name: /削除/ }));

    expect(screen.queryByTestId('court-score-C1')).not.toBeInTheDocument();
    expect(
      screen.getByRole('button', { name: '第1コート スコア入力' }),
    ).toBeInTheDocument();
  });

  it('executes overflow MatchMenuSheet actions (fairness, standings, share, extend, reshuffle, reset)', async () => {
    const user = userEvent.setup();

    useSessionStore.getState().updateSetup({
      playerCount: 8,
      courtCount: 2,
      targetRounds: 4,
    });

    const firstMatch = useSessionStore.getState().rounds[0]?.matches[0];

    if (!firstMatch) {
      throw new Error('Expected first match');
    }

    useSessionStore.getState().recordMatchScore(0, firstMatch.matchId, 21, 15);
    const lockedRound0 = useSessionStore.getState().rounds[0];
    const seedBefore = useSessionStore.getState().config.seed;

    renderMatchPage();

    // 1. Persistent live region starts empty, then announces reshuffle via menu
    expect(screen.getByTestId('reshuffle-toast-region')).toHaveTextContent('');
    await user.click(screen.getByRole('button', { name: 'メニュー' }));
    await user.click(
      screen.getByRole('button', { name: '残り試合を再シャッフル' }),
    );

    expect(useSessionStore.getState().config.seed).toBe(seedBefore + 1);
    expect(useSessionStore.getState().rounds[0]).toEqual(lockedRound0);
    expect(screen.getByTestId('reshuffle-toast-region')).toHaveTextContent(
      '残り試合を再シャッフルしました',
    );

    // 2. Default-named player buttons start with visible '#N X試合' and append 'メンバー N'
    expect(
      screen.getByRole('button', { name: /^#2 \d+試合 メンバー 2$/ }),
    ).toBeInTheDocument();

    // 3. Extend +5 rounds via menu
    await user.click(screen.getByRole('button', { name: 'メニュー' }));
    await user.click(
      screen.getByRole('button', { name: '試合数を追加（+5試合）' }),
    );
    expect(useSessionStore.getState().rounds).toHaveLength(9);

    // 4. Open Fairness sheet via menu and verify in-sheet reshuffle toast & disabled state when all rounds are locked
    await user.click(screen.getByRole('button', { name: 'メニュー' }));
    await user.click(screen.getByRole('button', { name: '公平性チェック' }));
    const analyticsDialog = screen.getByRole('dialog');

    expect(analyticsDialog).toBeInTheDocument();
    await user.click(
      within(analyticsDialog).getByRole('button', {
        name: '残り試合を再シャッフル',
      }),
    );
    expect(
      within(analyticsDialog).getByText('残り試合を再シャッフルしました'),
    ).toBeInTheDocument();

    const finalMatch = useSessionStore.getState().rounds[8]?.matches[0];

    if (!finalMatch) {
      throw new Error('Expected final match');
    }

    act(() => {
      useSessionStore
        .getState()
        .recordMatchScore(8, finalMatch.matchId, 21, 19);
    });

    expect(
      within(analyticsDialog).getByRole('button', {
        name: '残り試合を再シャッフル',
      }),
    ).toBeDisabled();
    // Menu close did not steal focus out of AnalyticsSheet during handoff
    await waitFor(() => {
      expect(analyticsDialog.contains(document.activeElement)).toBe(true);
    });
    await user.keyboard('{Escape}');
    await waitFor(() => {
      expect(screen.getByRole('button', { name: 'メニュー' })).toHaveFocus();
    });

    // RosterSheet restores focus to its opener on close
    const rosterBtn = screen.getByRole('button', { name: 'メンバー' });

    await user.click(rosterBtn);
    expect(screen.getByRole('dialog')).toBeInTheDocument();
    await user.keyboard('{Escape}');
    await waitFor(() => {
      expect(rosterBtn).toHaveFocus();
    });

    await user.click(screen.getByRole('button', { name: 'メニュー' }));
    expect(
      screen.getByRole('button', { name: '残り試合を再シャッフル' }),
    ).toBeDisabled();
    await user.keyboard('{Escape}');
    await waitFor(() => {
      expect(screen.getByRole('button', { name: 'メニュー' })).toHaveFocus();
    });

    // 5. Open QR share dialog via menu -> keeps focus inside share dialog, returns focus to メニュー on close
    await user.click(screen.getByRole('button', { name: 'メニュー' }));
    await user.click(
      screen.getByRole('button', { name: 'QRコード・URLで共有' }),
    );
    const shareDialog = screen.getByRole('dialog');

    expect(shareDialog).toBeInTheDocument();
    await waitFor(() => {
      expect(shareDialog.contains(document.activeElement)).toBe(true);
    });
    await user.keyboard('{Escape}');
    await waitFor(() => {
      expect(screen.getByRole('button', { name: 'メニュー' })).toHaveFocus();
    });

    // 6. Two-step reset session confirmation preserves focus and navigates back to '/'
    await user.click(screen.getByRole('button', { name: 'メニュー' }));
    await user.click(screen.getByRole('button', { name: '最初からやり直す' }));
    const cancelMenuResetBtn = screen.getByRole('button', {
      name: 'キャンセル',
    });
    expect(cancelMenuResetBtn).toHaveFocus();
    await user.click(cancelMenuResetBtn);
    const restoredMenuResetBtn = screen.getByRole('button', {
      name: '最初からやり直す',
    });
    expect(restoredMenuResetBtn).toBeInTheDocument();
    expect(restoredMenuResetBtn).toHaveFocus();

    await user.click(restoredMenuResetBtn);
    await user.click(screen.getByRole('button', { name: '初期化する' }));

    expect(screen.getByTestId('setup-route')).toBeInTheDocument();
  });

  it('supports singles 1v1 rendering, paused players row, empty state, and consecutive-rest danger threshold', async () => {
    const user = userEvent.setup();

    useSessionStore.getState().updateSetup({
      mode: 'singles',
      playerCount: 3,
      courtCount: 1,
      targetRounds: 3,
    });
    useSessionStore.getState().togglePlayerActive('p3');

    const view = renderMatchPage();

    expect(screen.getByText('休憩中')).toBeInTheDocument();
    const pausedChip = screen.getByRole('button', {
      name: '#3 (0試合) 休憩中 メンバー 3',
    });
    expect(pausedChip).toHaveClass('max-w-full');

    view.unmount();

    // Empty state when fewer than 2 active players remain in singles
    useSessionStore.getState().togglePlayerActive('p2');
    const emptyView = renderMatchPage();

    expect(
      screen.getByRole('heading', {
        level: 1,
        name: '対戦を組める人数・コートがありません',
      }),
    ).toBeInTheDocument();
    expect(screen.getByRole('link', { name: '条件設定へ' })).toHaveAttribute(
      'href',
      '/',
    );

    await user.click(screen.getByRole('button', { name: 'メンバー調整' }));
    expect(screen.getByRole('dialog')).toBeInTheDocument();

    emptyView.unmount();

    // Consecutive-rest badge: amber when within allowed limit, bg-danger when exceeding limit
    const players5 = useSessionStore
      .getState()
      .players.slice(0, 5)
      .map((p) => ({ ...p, active: true }));

    useSessionStore.setState({
      config: {
        ...useSessionStore.getState().config,
        mode: 'doubles',
        courtIds: ['C1'],
      },
      players: players5,
      currentRoundIndex: 1,
      rounds: [
        {
          roundIndex: 0,
          matches: [
            {
              matchId: 'r0-C1',
              courtId: 'C1',
              teamA: { playerIds: ['p1', 'p2'] },
              teamB: { playerIds: ['p3', 'p4'] },
            },
          ],
          restingPlayerIds: ['p5'],
        },
        {
          roundIndex: 1,
          matches: [
            {
              matchId: 'r1-C1',
              courtId: 'C1',
              teamA: { playerIds: ['p1', 'p3'] },
              teamB: { playerIds: ['p2', 'p4'] },
            },
          ],
          restingPlayerIds: ['p5'],
        },
      ],
    });

    renderMatchPage();

    const excessBadge = screen.getByText('2連続休');

    expect(excessBadge).toHaveClass('bg-danger');
  });

  it('displays actual cumulative scheduled game counts for deleted historical players on locked rounds across CourtCard and WaitingQueueCard', async () => {
    const user = userEvent.setup();

    // 1. Reproduction flow: score Round 1 to lock it, remove a participating player via RosterSheet UI, and verify CourtCard count
    useSessionStore.getState().updateSetup({
      playerCount: 8,
      courtCount: 2,
      targetRounds: 4,
    });

    const round0Match = useSessionStore.getState().rounds[0]?.matches[0];

    if (!round0Match) {
      throw new Error('Expected round 0 match');
    }

    const reproductionView = renderMatchPage();

    act(() => {
      useSessionStore
        .getState()
        .recordMatchScore(0, round0Match.matchId, 21, 15);
    });

    await user.click(screen.getByRole('button', { name: 'メンバー' }));
    const rosterDialog = screen.getByRole('dialog');

    await user.click(
      within(rosterDialog).getByRole('button', { name: 'メンバー 4を削除' }),
    );
    await user.click(
      within(rosterDialog).getByRole('button', { name: '閉じる' }),
    );

    await waitFor(() => {
      expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    });

    expect(
      screen.getByRole('button', { name: 'p4 1試合' }),
    ).toBeInTheDocument();
    expect(
      screen.queryByRole('button', { name: 'p4 0試合' }),
    ).not.toBeInTheDocument();

    reproductionView.unmount();

    // 2. Multi-round cumulative counts across CourtCard (teamA / teamB) and WaitingQueueCard (resting / paused)
    useSessionStore.setState({
      config: {
        ...useSessionStore.getState().config,
        mode: 'doubles',
        courtIds: ['C1'],
        targetRounds: 3,
      },
      players: [
        { id: 'p1', number: 1, name: 'メンバー 1', tier: 'B', active: true },
        { id: 'p2', number: 2, name: 'メンバー 2', tier: 'B', active: true },
        { id: 'p3', number: 3, name: 'メンバー 3', tier: 'B', active: true },
        { id: 'p6', number: 6, name: 'メンバー 6', tier: 'B', active: false },
      ],
      currentRoundIndex: 0,
      playedRoundIndices: [0, 1, 2],
      rounds: [
        {
          roundIndex: 0,
          matches: [
            {
              matchId: 'r0-C1',
              courtId: 'C1',
              teamA: { playerIds: ['p1', 'p2'] },
              teamB: { playerIds: ['p3', 'p4'] },
              score: { teamAScore: 21, teamBScore: 15, updatedAt: 100 },
            },
          ],
          restingPlayerIds: ['p5'],
        },
        {
          roundIndex: 1,
          matches: [
            {
              matchId: 'r1-C1',
              courtId: 'C1',
              teamA: { playerIds: ['p5', 'p1'] },
              teamB: { playerIds: ['p2', 'p3'] },
              score: { teamAScore: 19, teamBScore: 21, updatedAt: 200 },
            },
          ],
          restingPlayerIds: ['p4'],
        },
        {
          roundIndex: 2,
          matches: [
            {
              matchId: 'r2-C1',
              courtId: 'C1',
              teamA: { playerIds: ['p4', 'p1'] },
              teamB: { playerIds: ['p2', 'p3'] },
              score: { teamAScore: 21, teamBScore: 18, updatedAt: 300 },
            },
          ],
          restingPlayerIds: ['p5'],
        },
      ],
    });

    renderMatchPage();

    // Round 1 (index 0): p4 plays in teamB (1 game), p5 rests (0 games), p6 is paused (0 games)
    expect(
      screen.getByRole('button', { name: 'p4 1試合' }),
    ).toBeInTheDocument();
    expect(
      screen.getByRole('button', { name: '#1 1試合 メンバー 1' }),
    ).toBeInTheDocument();
    expect(
      screen.getByRole('button', { name: 'p5 (0試合) 休憩中' }),
    ).toBeInTheDocument();
    expect(
      screen.getByRole('button', { name: '#6 (0試合) 休憩中 メンバー 6' }),
    ).toBeInTheDocument();

    // Round 2 (index 1): p5 plays in teamA (1 game), p4 rests with cumulative 1 game from Round 1
    act(() => {
      useSessionStore.getState().setRound(1);
    });

    expect(
      screen.getByRole('button', { name: 'p5 1試合' }),
    ).toBeInTheDocument();
    expect(
      screen.getByRole('button', { name: '#1 2試合 メンバー 1' }),
    ).toBeInTheDocument();
    expect(
      screen.getByRole('button', { name: 'p4 (1試合) 休憩中' }),
    ).toBeInTheDocument();
    expect(
      screen.queryByRole('button', { name: 'p4 (0試合) 休憩中' }),
    ).not.toBeInTheDocument();

    // Round 3 (index 2): p4 plays in teamA (2 cumulative games), p5 rests with 1 game from Round 2
    act(() => {
      useSessionStore.getState().setRound(2);
    });

    expect(
      screen.getByRole('button', { name: 'p4 2試合' }),
    ).toBeInTheDocument();
    expect(
      screen.getByRole('button', { name: '#1 3試合 メンバー 1' }),
    ).toBeInTheDocument();
    expect(
      screen.getByRole('button', { name: 'p5 (1試合) 休憩中' }),
    ).toBeInTheDocument();
  });

  it('displays carried-over cumulative scheduled game counts for paused players without incrementing on subsequent paused rounds', async () => {
    const user = userEvent.setup();

    useSessionStore.getState().updateSetup({
      playerCount: 5,
      courtCount: 1,
      targetRounds: 3,
    });

    const round0Match = useSessionStore.getState().rounds[0]?.matches[0];

    if (!round0Match) {
      throw new Error('Expected round 0 match');
    }

    const pausedPlayerId = round0Match.teamA.playerIds[0];

    if (!pausedPlayerId) {
      throw new Error('Expected participating player in round 0');
    }

    const pausedPlayer = useSessionStore
      .getState()
      .players.find((player) => player.id === pausedPlayerId);

    if (!pausedPlayer) {
      throw new Error('Expected paused player in store');
    }

    useSessionStore.getState().recordMatchScore(0, round0Match.matchId, 21, 15);

    renderMatchPage();

    await user.click(screen.getByRole('button', { name: 'メンバー' }));
    const rosterDialog = screen.getByRole('dialog');

    await user.click(
      within(rosterDialog).getByRole('button', {
        name: `参加中：${pausedPlayer.name}を休憩中にする`,
      }),
    );
    await user.click(
      within(rosterDialog).getByRole('button', { name: '閉じる' }),
    );

    await waitFor(() => {
      expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    });

    // Round 2 (index 1): carried-over count from locked Round 1 is 1
    await user.click(screen.getByRole('button', { name: '次の試合' }));

    expect(screen.getByRole('heading', { level: 1 })).toHaveTextContent(
      '第 2 試合',
    );
    expect(
      screen.getByRole('heading', { name: '待機中・0名' }),
    ).toBeInTheDocument();
    const round2CourtSection = screen.getByRole('region', {
      name: 'コート対戦表',
    });

    expect(
      within(round2CourtSection).queryByRole('button', {
        name: new RegExp(`^#${pausedPlayer.number} `),
      }),
    ).not.toBeInTheDocument();
    expect(
      screen.getByRole('button', {
        name: `#${pausedPlayer.number} (1試合) 休憩中 ${pausedPlayer.name}`,
      }),
    ).toBeInTheDocument();
    expect(
      screen.queryByRole('button', {
        name: `#${pausedPlayer.number} (0試合) 休憩中 ${pausedPlayer.name}`,
      }),
    ).not.toBeInTheDocument();

    // Round 3 (index 2): count does not increment while paused
    await user.click(screen.getByRole('button', { name: '次の試合' }));

    expect(screen.getByRole('heading', { level: 1 })).toHaveTextContent(
      '第 3 試合',
    );
    expect(
      screen.getByRole('heading', { name: '待機中・0名' }),
    ).toBeInTheDocument();
    const round3CourtSection = screen.getByRole('region', {
      name: 'コート対戦表',
    });

    expect(
      within(round3CourtSection).queryByRole('button', {
        name: new RegExp(`^#${pausedPlayer.number} `),
      }),
    ).not.toBeInTheDocument();
    expect(
      screen.getByRole('button', {
        name: `#${pausedPlayer.number} (1試合) 休憩中 ${pausedPlayer.name}`,
      }),
    ).toBeInTheDocument();
    expect(
      screen.queryByRole('button', {
        name: `#${pausedPlayer.number} (2試合) 休憩中 ${pausedPlayer.name}`,
      }),
    ).not.toBeInTheDocument();
  });
});
