import { MemoryRouter, Route, Routes } from 'react-router';
import { act, cleanup, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { createInitialSessionState, useSessionStore } from '@/state';
import { SetupPage } from '../SetupPage';

function renderSetupPage(initialEntry = '/') {
  return render(
    <MemoryRouter initialEntries={[initialEntry]}>
      <Routes>
        <Route path="/" element={<SetupPage />} />
        <Route path="/match" element={<div>MATCH_ROUTE_LANDING</div>} />
      </Routes>
    </MemoryRouter>,
  );
}

describe('SetupPage', () => {
  beforeEach(() => {
    localStorage.clear();
    useSessionStore.setState({
      ...createInitialSessionState(),
    });
  });

  afterEach(() => {
    cleanup();
  });

  it('renders a single Rally Draw h1 heading, no slider, and shows return link only when session has active data', async () => {
    const user = userEvent.setup();
    const { unmount } = renderSetupPage();

    const headings = screen.getAllByRole('heading', { level: 1 });

    expect(headings).toHaveLength(1);
    expect(headings[0]).toHaveTextContent('Rally Draw');
    expect(screen.queryByRole('slider')).not.toBeInTheDocument();
    expect(screen.getByText('人数とコートを選んで即作成')).toBeInTheDocument();
    expect(
      screen.queryByRole('link', { name: '対戦表へ戻る →' }),
    ).not.toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: '参加人数を増やす' }));

    expect(useSessionStore.getState().players).toHaveLength(9);

    unmount();

    act(() => {
      useSessionStore.getState().updatePlayer('p1', { name: '佐藤' });
    });

    renderSetupPage();

    expect(screen.getByText('9名')).toBeInTheDocument();

    const returnLink = screen.getByRole('link', { name: '対戦表へ戻る →' });

    expect(returnLink).toBeInTheDocument();

    await user.click(returnLink);

    expect(screen.getByText('MATCH_ROUTE_LANDING')).toBeInTheDocument();
  });

  it('updates player count via -/+ steppers and quick-pick chips and displays active badge when players are on break', async () => {
    const user = userEvent.setup();
    renderSetupPage();

    const decBtn = screen.getByRole('button', { name: '参加人数を減らす' });
    const incBtn = screen.getByRole('button', { name: '参加人数を増やす' });

    await user.click(incBtn);
    await user.click(incBtn);

    expect(useSessionStore.getState().players).toHaveLength(10);
    expect(screen.getByText('10名')).toBeInTheDocument();

    await user.click(decBtn);

    expect(useSessionStore.getState().players).toHaveLength(9);
    expect(screen.getByText('9名')).toBeInTheDocument();

    const preset12 = screen.getByRole('button', { name: '12' });

    await user.click(preset12);

    expect(useSessionStore.getState().players).toHaveLength(12);
    expect(screen.getByText('12名')).toBeInTheDocument();
    expect(preset12).toHaveAttribute('aria-pressed', 'true');

    await user.click(screen.getByRole('button', { name: '4' }));

    expect(useSessionStore.getState().players).toHaveLength(4);
    expect(decBtn).toBeDisabled();

    act(() => {
      useSessionStore.getState().updateSetup({ playerCount: 8 });
      useSessionStore.getState().togglePlayerActive('p2');
    });

    expect(screen.getByText('参加中 7名 / 全8名')).toBeInTheDocument();
  });

  it('switches between doubles and singles and requires inline confirmation only when scores are recorded', async () => {
    const user = userEvent.setup();
    renderSetupPage();

    expect(screen.getByText('8名なら最大2面で同時進行')).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: 'シングルス' }));

    expect(useSessionStore.getState().config.mode).toBe('singles');
    expect(screen.getByText('8名なら最大4面で同時進行')).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: 'ダブルス' }));

    expect(useSessionStore.getState().config.mode).toBe('doubles');

    const firstMatch = useSessionStore.getState().rounds[0]?.matches[0];

    expect(firstMatch).toBeDefined();

    if (firstMatch) {
      act(() => {
        useSessionStore
          .getState()
          .recordMatchScore(0, firstMatch.matchId, 21, 16);
      });
    }

    await user.click(screen.getByRole('button', { name: 'シングルス' }));

    const confirmRegion = screen.getByRole('region', {
      name: '変更して再作成',
    });

    expect(confirmRegion).toBeInTheDocument();
    expect(useSessionStore.getState().config.mode).toBe('doubles');

    await user.click(screen.getByRole('button', { name: 'キャンセル' }));

    expect(
      screen.queryByRole('region', { name: '変更して再作成' }),
    ).not.toBeInTheDocument();
    expect(useSessionStore.getState().config.mode).toBe('doubles');
    expect(
      useSessionStore.getState().rounds[0]?.matches[0]?.score,
    ).toMatchObject({
      teamAScore: 21,
      teamBScore: 16,
    });

    await user.click(screen.getByRole('button', { name: 'シングルス' }));
    await user.click(screen.getByRole('button', { name: '変更して再作成' }));

    expect(useSessionStore.getState().config.mode).toBe('singles');
    expect(
      useSessionStore
        .getState()
        .rounds.some((round) =>
          round.matches.some((match) => match.score !== undefined),
        ),
    ).toBe(false);
  });

  it('selects court count 1面..6面, displays effective court note when exceeding capacity, and blocks start when players are insufficient', async () => {
    const user = userEvent.setup();
    useSessionStore.getState().updateSetup({
      playerCount: 16,
      courtCount: 2,
    });

    renderSetupPage();

    expect(screen.getByRole('button', { name: '2面' })).toHaveAttribute(
      'aria-pressed',
      'true',
    );

    await user.click(screen.getByRole('button', { name: '4面' }));

    expect(useSessionStore.getState().config.courtIds).toEqual([
      'C1',
      'C2',
      'C3',
      'C4',
    ]);

    await user.click(screen.getByRole('button', { name: '6面' }));

    expect(useSessionStore.getState().config.courtIds).toEqual([
      'C1',
      'C2',
      'C3',
      'C4',
      'C5',
      'C6',
    ]);
    expect(screen.getByText('4面で編成されます')).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: '1面' }));

    expect(useSessionStore.getState().config.courtIds).toEqual(['C1']);
    expect(screen.queryByText(/面で編成されます/)).not.toBeInTheDocument();

    // Legacy non-prefix courtIds (['C2', 'C4']) are preserved when clicking already-selected 2面
    act(() => {
      useSessionStore.getState().updateSetup({ courtIds: ['C2', 'C4'] });
    });
    const roundsBeforeSameCount = useSessionStore.getState().rounds;

    expect(screen.getByRole('button', { name: '2面' })).toHaveAttribute(
      'aria-pressed',
      'true',
    );
    await user.click(screen.getByRole('button', { name: '2面' }));
    expect(useSessionStore.getState().config.courtIds).toEqual(['C2', 'C4']);
    expect(useSessionStore.getState().rounds).toBe(roundsBeforeSameCount);

    // Legacy empty courtIds ([]) shows zero selected courts and disables start CTA
    act(() => {
      useSessionStore.getState().updateSetup({ courtIds: [] });
    });

    for (const label of ['1面', '2面', '3面', '4面', '5面', '6面']) {
      expect(screen.getByRole('button', { name: label })).toHaveAttribute(
        'aria-pressed',
        'false',
      );
    }

    expect(
      screen.getByRole('button', { name: '対戦表を作成 →' }),
    ).toBeDisabled();

    act(() => {
      useSessionStore.getState().updateSetup({
        courtCount: 1,
        playerCount: 2,
        mode: 'doubles',
      });
    });

    expect(screen.getByRole('alert')).toHaveTextContent(
      '試合開始にはあと2名の参加者が必要です',
    );
    expect(
      screen.getByRole('button', { name: '対戦表を作成 →' }),
    ).toBeDisabled();
  });

  it('updates target rounds and disables decreasing below locked rounds count', async () => {
    const user = userEvent.setup();
    renderSetupPage();

    const decRounds = screen.getByRole('button', { name: '試合数を減らす' });
    const incRounds = screen.getByRole('button', { name: '試合数を増やす' });

    await user.click(incRounds);

    expect(useSessionStore.getState().config.targetRounds).toBe(11);
    expect(screen.getByText('11試合')).toBeInTheDocument();

    await user.click(decRounds);
    await user.click(decRounds);

    expect(useSessionStore.getState().config.targetRounds).toBe(9);
    expect(screen.getByText('9試合')).toBeInTheDocument();

    const round5Match = useSessionStore.getState().rounds[4]?.matches[0];

    expect(round5Match).toBeDefined();

    if (round5Match) {
      act(() => {
        useSessionStore
          .getState()
          .recordMatchScore(4, round5Match.matchId, 21, 18);
        useSessionStore.getState().updateSetup({ targetRounds: 5 });
      });
    }

    expect(decRounds).toBeDisabled();
  });

  it('keeps 詳細オプション collapsed by default, expands to toggle balance, timer presets, roster sheet, and 2-step reset', async () => {
    const user = userEvent.setup();
    renderSetupPage();

    const toggleBtn = screen.getByRole('button', {
      name: /詳細オプション/,
    });

    expect(toggleBtn).toHaveAttribute('aria-expanded', 'false');
    expect(toggleBtn).not.toHaveAttribute('aria-controls');
    expect(
      screen.getByText('未設定（名前・タイマー・バランス）'),
    ).toBeInTheDocument();
    expect(
      screen.queryByRole('switch', { name: 'レベルバランス考慮' }),
    ).not.toBeInTheDocument();

    await user.click(toggleBtn);

    expect(toggleBtn).toHaveAttribute('aria-expanded', 'true');
    expect(toggleBtn).toHaveAttribute('aria-controls');

    const balanceSwitch = screen.getByRole('switch', {
      name: 'レベルバランス考慮',
    });
    const timerSwitch = screen.getByRole('switch', {
      name: '試合タイマーを使用',
    });

    expect(balanceSwitch).toHaveAttribute('aria-checked', 'false');
    expect(timerSwitch).toHaveAttribute('aria-checked', 'false');
    expect(
      screen.queryByRole('button', { name: '7分' }),
    ).not.toBeInTheDocument();

    await user.click(balanceSwitch);

    expect(useSessionStore.getState().config.balanceTiers).toBe(true);
    expect(screen.getByText('バランス考慮ON')).toBeInTheDocument();

    await user.click(timerSwitch);

    expect(useSessionStore.getState().timerEnabled).toBe(true);
    expect(
      screen.getByText('タイマー10分・バランス考慮ON'),
    ).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: '7分' }));

    expect(useSessionStore.getState().config.timerSeconds).toBe(420);
    expect(useSessionStore.getState().timerRemainingSeconds).toBe(420);
    expect(screen.getByText('タイマー7分・バランス考慮ON')).toBeInTheDocument();

    await user.click(
      screen.getByRole('button', { name: 'メンバー名・参加状態を編集' }),
    );

    expect(screen.getByRole('dialog')).toBeInTheDocument();

    await user.keyboard('{Escape}');

    await user.click(
      screen.getByRole('button', { name: '設定と記録を初期化' }),
    );

    expect(
      screen.getByText(
        '現在の設定・対戦表・スコア記録をすべて初期状態に戻しますか？',
      ),
    ).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: 'キャンセル' }));

    expect(useSessionStore.getState().config.balanceTiers).toBe(true);

    await user.click(
      screen.getByRole('button', { name: '設定と記録を初期化' }),
    );
    await user.click(screen.getByRole('button', { name: '初期化する' }));

    expect(useSessionStore.getState().config.balanceTiers).toBe(false);
    expect(useSessionStore.getState().timerEnabled).toBe(false);
    expect(useSessionStore.getState().config.timerSeconds).toBe(600);
    expect(
      screen.getByText('未設定（名前・タイマー・バランス）'),
    ).toBeInTheDocument();
  });

  it('navigates to /match when clicking 対戦表を作成 →', async () => {
    const user = userEvent.setup();
    renderSetupPage();

    const createBtn = screen.getByRole('button', { name: '対戦表を作成 →' });

    expect(createBtn).toBeEnabled();

    await user.click(createBtn);

    expect(screen.getByText('MATCH_ROUTE_LANDING')).toBeInTheDocument();
  });
});
