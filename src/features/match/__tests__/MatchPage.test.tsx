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
      courtIds: ['C4', 'C2'],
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

    expect(screen.getByText('第2コート')).toBeInTheDocument();
    expect(screen.getByText('第4コート')).toBeInTheDocument();
    expect(screen.queryByText('第1コート')).not.toBeInTheDocument();
    expect(screen.queryByText('TEAM A')).not.toBeInTheDocument();
    expect(screen.queryByText('ダブルス')).not.toBeInTheDocument();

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

  it('lists resting players in WaitingQueueCard without 1-streak clutter and opens RosterSheet', async () => {
    const user = userEvent.setup();

    useSessionStore.getState().updateSetup({
      playerCount: 10,
      courtIds: ['C1', 'C2'],
      targetRounds: 5,
    });

    const state = useSessionStore.getState();
    const round0 = state.rounds[0];

    if (!round0) {
      throw new Error('Expected round 0 to exist');
    }

    expect(round0.restingPlayerIds).toHaveLength(2);

    renderMatchPage();

    const queueHeading = screen.getByRole('heading', {
      name: '待機中・2名',
    });
    const queueSection = queueHeading.closest('section');

    expect(queueSection).not.toBeNull();

    if (!queueSection) {
      throw new Error('Expected waiting queue section');
    }

    expect(within(queueSection).getAllByText('(0試合)')).toHaveLength(2);
    expect(within(queueSection).queryByText('1連続休')).not.toBeInTheDocument();

    await user.click(
      within(queueSection).getByRole('button', {
        name: '+ 途中参加・休憩調整',
      }),
    );

    expect(screen.getByRole('dialog')).toBeInTheDocument();
  });

  it('navigates rounds, toggles direct round picker tabs with keyboard support, and offers +5試合追加 on final round', async () => {
    const user = userEvent.setup();

    useSessionStore.getState().updateSetup({
      playerCount: 4,
      courtIds: ['C1'],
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

    const tabs = screen.getAllByRole('tab');

    expect(tabs).toHaveLength(3);
    expect(tabs[0]).toHaveAttribute('aria-selected', 'true');

    tabs[0]?.focus();
    await user.keyboard('{ArrowRight}');
    expect(tabs[1]).toHaveAttribute('aria-selected', 'true');
    expect(
      screen.getByRole('heading', { level: 1, name: /第 2 試合/ }),
    ).toBeInTheDocument();

    await user.keyboard('{End}');
    expect(tabs[2]).toHaveAttribute('aria-selected', 'true');
    expect(screen.getByText('最終試合')).toBeInTheDocument();

    // Close picker by activating a tab -> focus returns to round toggle button
    tabs[1]?.focus();
    await user.keyboard('{Enter}');
    expect(screen.queryByRole('tablist')).not.toBeInTheDocument();
    expect(roundToggleBtn).toHaveFocus();
    expect(
      screen.getByRole('heading', { level: 1, name: /第 2 試合/ }),
    ).toBeInTheDocument();

    // Advance to final round (3/3) -> quick "+5試合追加" button appears
    await user.click(screen.getByRole('button', { name: '次の試合' }));
    expect(screen.getByText('最終試合')).toBeInTheDocument();

    const quickExtendBtn = screen.getByRole('button', { name: '+5試合追加' });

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

  it('hides timer bar by default and shows slim 1-line timer bar when enabled', async () => {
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

    // Hide timer via inline close button
    await user.click(screen.getByRole('button', { name: 'タイマーを隠す' }));
    expect(useSessionStore.getState().timerEnabled).toBe(false);
    expect(screen.queryByTestId('timer-display')).not.toBeInTheDocument();
  });

  it('toggles player highlight and renders dismiss chip only while a player is highlighted', async () => {
    const user = userEvent.setup();

    useSessionStore.getState().updateSetup({
      playerCount: 8,
      courtIds: ['C1', 'C2'],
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
      name: /#1 佐藤 のハイライトを解除/,
    });

    await user.click(clearBtn);

    expect(playerBtn).toHaveAttribute('aria-pressed', 'false');
    expect(
      screen.queryByRole('button', { name: /ハイライトを解除/ }),
    ).not.toBeInTheDocument();
  });

  it('records, updates, and clears match scores through ScoreEntryModal', async () => {
    const user = userEvent.setup();

    useSessionStore.getState().updateSetup({
      playerCount: 4,
      courtIds: ['C1'],
      targetRounds: 3,
    });

    renderMatchPage();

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
      courtIds: ['C1', 'C2'],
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

    // 2. Default-named player buttons include both #N and メンバー N in accessible names
    expect(
      screen.getByRole('button', { name: /^#2 メンバー 2 \d+試合$/ }),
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

    // 6. Two-step reset session confirmation navigates back to '/'
    await user.click(screen.getByRole('button', { name: 'メニュー' }));
    await user.click(screen.getByRole('button', { name: '最初からやり直す' }));
    await user.click(screen.getByRole('button', { name: 'キャンセル' }));
    expect(
      screen.getByRole('button', { name: '最初からやり直す' }),
    ).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: '最初からやり直す' }));
    await user.click(screen.getByRole('button', { name: '初期化する' }));

    expect(screen.getByTestId('setup-route')).toBeInTheDocument();
  });

  it('supports singles 1v1 rendering, paused players row, empty state, and consecutive-rest danger threshold', async () => {
    const user = userEvent.setup();

    useSessionStore.getState().updateSetup({
      mode: 'singles',
      playerCount: 3,
      courtIds: ['C1'],
      targetRounds: 3,
    });
    useSessionStore.getState().togglePlayerActive('p3');

    const view = renderMatchPage();

    expect(screen.getByText('休憩中')).toBeInTheDocument();
    expect(screen.getByText('#3')).toBeInTheDocument();

    view.unmount();

    // Empty state when 0 courts are selected
    useSessionStore.getState().updateSetup({ courtIds: [] });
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
});
