import { MemoryRouter, Route, Routes } from 'react-router';
import { act, cleanup, render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import {
  createInitialSessionState,
  getTranslations,
  useSessionStore,
} from '@/state';
import { SetupPage } from '../SetupPage';

function renderSetupPage(initialEntry = '/settings') {
  return render(
    <MemoryRouter initialEntries={[initialEntry]}>
      <Routes>
        <Route path="/settings" element={<SetupPage />} />
        <Route path="/match" element={<div>MATCH_ROUTE_LANDING</div>} />
      </Routes>
    </MemoryRouter>,
  );
}

describe('SetupPage', () => {
  beforeAll(() => {
    if (typeof globalThis.ResizeObserver === 'undefined') {
      // Radix Slider requires ResizeObserver, which jsdom does not implement.
      globalThis.ResizeObserver = class ResizeObserver {
        observe = () => undefined;
        unobserve = () => undefined;
        disconnect = () => undefined;
      };
    }
  });

  beforeEach(() => {
    localStorage.clear();
    useSessionStore.setState({
      ...createInitialSessionState(),
    });
  });

  afterEach(() => {
    cleanup();
  });

  it('renders a single h1 heading and persists edits directly to sessionStore without draft loss', async () => {
    const user = userEvent.setup();
    const { unmount } = renderSetupPage();

    const headings = screen.getAllByRole('heading', { level: 1 });

    expect(headings).toHaveLength(1);
    expect(headings[0]).toHaveTextContent('試合設定');

    await user.click(screen.getByRole('button', { name: '参加人数を増やす' }));

    expect(useSessionStore.getState().players).toHaveLength(9);

    unmount();
    renderSetupPage();

    expect(screen.getByText('9名')).toBeInTheDocument();
  });

  it('updates player count via -/+ steppers, preset chips, and slider keyboard control', async () => {
    const user = userEvent.setup();
    renderSetupPage();

    const decBtn = screen.getByRole('button', { name: '参加人数を減らす' });
    const incBtn = screen.getByRole('button', { name: '参加人数を増やす' });
    const slider = screen.getByRole('slider', { name: '参加人数スライダー' });

    expect(slider).toHaveAttribute('aria-valuemin', '2');
    expect(slider).toHaveAttribute('aria-valuemax', '24');
    expect(slider).toHaveAttribute('aria-valuenow', '8');

    slider.focus();
    await user.keyboard('{ArrowRight}');

    expect(useSessionStore.getState().players).toHaveLength(9);

    await user.click(incBtn);

    expect(useSessionStore.getState().players).toHaveLength(10);
    expect(screen.getByText('10名')).toBeInTheDocument();

    await user.click(decBtn);
    await user.click(decBtn);

    expect(useSessionStore.getState().players).toHaveLength(8);
    expect(screen.getByText('8名')).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: '12' }));

    expect(useSessionStore.getState().players).toHaveLength(12);
    expect(screen.getByText('12名')).toBeInTheDocument();
  });

  it('switches between doubles and singles and updates capacity hints and standby courts', async () => {
    const user = userEvent.setup();
    useSessionStore.getState().updateSetup({
      playerCount: 6,
      courtIds: ['C1', 'C2'],
      mode: 'doubles',
    });

    renderSetupPage();

    expect(screen.getByText('1コートあたり4名')).toBeInTheDocument();

    const c1Tile = screen.getByRole('button', { name: /C1/ });
    const c2Tile = screen.getByRole('button', { name: /C2/ });

    expect(c1Tile).toHaveAttribute('data-court-state', 'active');
    expect(c2Tile).toHaveAttribute('data-court-state', 'standby');
    expect(c2Tile).toHaveTextContent('待機（人数不足）');

    await user.click(screen.getByRole('button', { name: 'シングルス' }));

    expect(useSessionStore.getState().config.mode).toBe('singles');
    expect(screen.getByText('1コートあたり2名')).toBeInTheDocument();
    expect(c2Tile).toHaveAttribute('data-court-state', 'active');
    expect(c2Tile).toHaveTextContent('使用中');

    await user.click(screen.getByRole('button', { name: 'ダブルス' }));

    expect(useSessionStore.getState().config.mode).toBe('doubles');
    expect(c2Tile).toHaveAttribute('data-court-state', 'standby');
  });

  it('requires inline confirmation before switching match format when scores are recorded', async () => {
    const user = userEvent.setup();
    const t = getTranslations('ja');
    const firstMatch = useSessionStore.getState().rounds[0]?.matches[0];

    expect(firstMatch).toBeDefined();

    if (firstMatch) {
      useSessionStore
        .getState()
        .recordMatchScore(0, firstMatch.matchId, 21, 16);
    }

    renderSetupPage();

    await user.click(screen.getByRole('button', { name: t.setup.singles }));

    const confirmRegion = screen.getByRole('region', {
      name: t.setup.confirmModeChangeCta,
    });

    expect(confirmRegion).toHaveTextContent(t.setup.confirmModeChange);
    expect(useSessionStore.getState().config.mode).toBe('doubles');
    expect(
      useSessionStore.getState().rounds[0]?.matches[0]?.score,
    ).toMatchObject({
      teamAScore: 21,
      teamBScore: 16,
    });

    await user.click(screen.getByRole('button', { name: t.match.scoreCancel }));

    expect(
      screen.queryByRole('region', { name: t.setup.confirmModeChangeCta }),
    ).not.toBeInTheDocument();
    expect(useSessionStore.getState().config.mode).toBe('doubles');
    expect(
      useSessionStore.getState().rounds[0]?.matches[0]?.score,
    ).toMatchObject({
      teamAScore: 21,
      teamBScore: 16,
    });

    await user.click(screen.getByRole('button', { name: t.setup.singles }));
    await user.click(
      screen.getByRole('button', { name: t.setup.confirmModeChangeCta }),
    );

    expect(
      screen.queryByRole('region', { name: t.setup.confirmModeChangeCta }),
    ).not.toBeInTheDocument();
    expect(useSessionStore.getState().config.mode).toBe('singles');
    expect(
      useSessionStore
        .getState()
        .rounds.some((round) =>
          round.matches.some((match) => match.score !== undefined),
        ),
    ).toBe(false);
  });

  it('toggles C3-C6 courts individually and handles select-all, recommended, and clear actions', async () => {
    const user = userEvent.setup();
    useSessionStore.getState().updateSetup({
      playerCount: 16,
      courtIds: ['C1', 'C2'],
    });

    renderSetupPage();

    const c3 = screen.getByRole('button', { name: /C3/ });
    const c4 = screen.getByRole('button', { name: /C4/ });
    const c5 = screen.getByRole('button', { name: /C5/ });
    const c6 = screen.getByRole('button', { name: /C6/ });

    expect(c3).toBeEnabled();
    expect(c4).toBeEnabled();
    expect(c5).toBeEnabled();
    expect(c6).toBeEnabled();

    await user.click(c3);
    await user.click(c5);

    expect(useSessionStore.getState().config.courtIds).toEqual([
      'C1',
      'C2',
      'C3',
      'C5',
    ]);

    await user.click(c3);

    expect(useSessionStore.getState().config.courtIds).toEqual([
      'C1',
      'C2',
      'C5',
    ]);

    await user.click(screen.getByRole('button', { name: '全選択' }));

    expect(useSessionStore.getState().config.courtIds).toEqual([
      'C1',
      'C2',
      'C3',
      'C4',
      'C5',
      'C6',
    ]);

    act(() => {
      useSessionStore.getState().updateSetup({ playerCount: 12 });
    });

    await user.click(screen.getByRole('button', { name: '推奨コート' }));

    expect(useSessionStore.getState().config.courtIds).toEqual([
      'C1',
      'C2',
      'C3',
    ]);

    await user.click(screen.getByRole('button', { name: '解除' }));

    expect(useSessionStore.getState().config.courtIds).toEqual([]);
  });

  it('displays validation warnings on 0 courts or insufficient players and disables Start CTA', async () => {
    const user = userEvent.setup();
    renderSetupPage();

    await user.click(screen.getByRole('button', { name: '解除' }));

    expect(
      screen.getByText('少なくとも1つのコートを選択してください'),
    ).toBeInTheDocument();

    const startButton = screen.getByRole('button', { name: '試合開始' });

    expect(startButton).toBeDisabled();

    act(() => {
      useSessionStore.getState().updateSetup({
        playerCount: 2,
        courtIds: ['C1'],
        mode: 'doubles',
      });
    });

    expect(
      screen.getByText('試合開始にはあと2名の参加者が必要です'),
    ).toBeInTheDocument();
    expect(startButton).toBeDisabled();
  });

  it('updates rounds, timer presets, tier balance switch, and resets session via inline confirmation', async () => {
    const user = userEvent.setup();
    renderSetupPage();

    await user.click(screen.getByRole('button', { name: '試合数を増やす' }));

    expect(useSessionStore.getState().config.targetRounds).toBe(11);

    await user.click(screen.getByRole('button', { name: '試合数を減らす' }));
    await user.click(screen.getByRole('button', { name: '試合数を減らす' }));

    expect(useSessionStore.getState().config.targetRounds).toBe(9);

    await user.click(screen.getByRole('button', { name: '7分' }));

    expect(useSessionStore.getState().config.timerSeconds).toBe(420);
    expect(useSessionStore.getState().timerRemainingSeconds).toBe(420);

    const balanceSwitch = screen.getByRole('switch', {
      name: 'レベルバランス考慮',
    });

    expect(balanceSwitch).toHaveAttribute('aria-checked', 'false');

    await user.click(balanceSwitch);

    expect(useSessionStore.getState().config.balanceTiers).toBe(true);
    expect(balanceSwitch).toHaveAttribute('aria-checked', 'true');

    await user.click(
      screen.getByRole('button', { name: 'セッションを初期化' }),
    );

    expect(
      screen.getByText(
        '現在の対戦表・スコア・名簿を初期状態にリセットしますか？',
      ),
    ).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: 'キャンセル' }));

    expect(useSessionStore.getState().config.targetRounds).toBe(9);

    await user.click(
      screen.getByRole('button', { name: 'セッションを初期化' }),
    );
    await user.click(
      screen.getByRole('button', { name: 'セッションをリセット' }),
    );

    expect(useSessionStore.getState().config.targetRounds).toBe(10);
    expect(useSessionStore.getState().config.timerSeconds).toBe(600);
    expect(useSessionStore.getState().config.balanceTiers).toBe(false);
  });

  it('navigates to /match when clicking the start CTA with a valid configuration', async () => {
    const user = userEvent.setup();
    renderSetupPage();

    const startButton = screen.getByRole('button', { name: '試合開始' });

    expect(startButton).toBeEnabled();

    await user.click(startButton);

    expect(screen.getByText('MATCH_ROUTE_LANDING')).toBeInTheDocument();
  });

  it('renders localized English copy when locale is switched to en', () => {
    useSessionStore.getState().setLocale('en');
    renderSetupPage();

    expect(
      screen.getByRole('heading', { level: 1, name: 'Session Setup' }),
    ).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Start Matches' })).toBeEnabled();
    expect(
      screen.getByRole('button', { name: 'Select All' }),
    ).toBeInTheDocument();
    expect(
      screen.getByRole('button', { name: 'Recommended' }),
    ).toBeInTheDocument();
  });

  it('disables decreasing targetRounds when reaching the locked rounds minimum', async () => {
    const user = userEvent.setup();
    const round5Match = useSessionStore.getState().rounds[4]?.matches[0];

    expect(round5Match).toBeDefined();

    if (round5Match) {
      useSessionStore
        .getState()
        .recordMatchScore(4, round5Match.matchId, 21, 16);
    }

    useSessionStore.getState().updateSetup({ targetRounds: 5 });

    renderSetupPage();

    const decreaseRoundsButton = screen.getByRole('button', {
      name: '試合数を減らす',
    });

    expect(decreaseRoundsButton).toBeDisabled();

    await user.click(screen.getByRole('button', { name: '試合数を増やす' }));

    expect(useSessionStore.getState().config.targetRounds).toBe(6);
    expect(decreaseRoundsButton).toBeEnabled();

    await user.click(decreaseRoundsButton);

    expect(useSessionStore.getState().config.targetRounds).toBe(5);
    expect(decreaseRoundsButton).toBeDisabled();
  });

  it('positions player count slider ticks proportionally without right-edge overflow', () => {
    renderSetupPage();

    const playersRegion = screen.getByRole('region', { name: '参加人数' });
    const tick2 = within(playersRegion).getByText('2', { selector: 'span' });
    const tick8 = within(playersRegion).getByText('8', { selector: 'span' });
    const tick16 = within(playersRegion).getByText('16', { selector: 'span' });
    const tick24 = within(playersRegion).getByText('24', { selector: 'span' });

    const tickContainer = tick2.parentElement;

    expect(tickContainer).not.toBeNull();
    expect(tickContainer).toHaveClass('relative', 'h-4', 'w-full');
    expect(tickContainer).not.toHaveClass('justify-between');

    expect(tick2).toHaveClass('left-0', 'translate-x-0');
    expect(tick24).toHaveClass('right-0');
    expect(tick24).not.toHaveClass('-translate-x-1/2');
    expect(tick24.style.left).toBe('');

    expect(tick8).toHaveClass('-translate-x-1/2');
    expect(tick8.style.left.endsWith('%')).toBe(true);
    expect(Number.parseFloat(tick8.style.left)).toBeCloseTo(
      ((8 - 2) / (24 - 2)) * 100,
      4,
    );

    expect(tick16).toHaveClass('-translate-x-1/2');
    expect(tick16.style.left.endsWith('%')).toBe(true);
    expect(Number.parseFloat(tick16.style.left)).toBeCloseTo(
      ((16 - 2) / (24 - 2)) * 100,
      4,
    );
  });
});
