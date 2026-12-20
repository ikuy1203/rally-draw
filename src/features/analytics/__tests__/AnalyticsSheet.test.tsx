import {
  cleanup,
  render,
  screen,
  waitFor,
  within,
} from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { MAX_SCORE_VALUE, type Player, type Round } from '@/domain';
import { createInitialSessionState, useSessionStore } from '@/state';
import { AnalyticsSheet } from '../AnalyticsSheet';

function resetStore() {
  localStorage.clear();
  useSessionStore.setState({
    ...createInitialSessionState(),
  });
}

function getStandingCells(playerId: string) {
  return within(screen.getByTestId(`standings-row-${playerId}`))
    .getAllByRole('cell')
    .slice(2)
    .map((cell) => cell.textContent);
}

describe('AnalyticsSheet', () => {
  afterEach(() => {
    cleanup();
  });

  beforeEach(() => {
    resetStore();
  });

  it('renders fairness tab by default and switches to standings tab showing empty completed-matches state', async () => {
    const user = userEvent.setup();
    render(<AnalyticsSheet open={true} onOpenChange={vi.fn()} />);

    const fairnessTab = screen.getByRole('tab', { name: '公平性チェック' });
    const standingsTab = screen.getByRole('tab', { name: '戦績・履歴' });

    expect(fairnessTab).toHaveAttribute('aria-selected', 'true');
    expect(standingsTab).toHaveAttribute('aria-selected', 'false');
    expect(screen.getByTestId('fairness-health-pill')).toHaveTextContent(
      'バランス良好',
    );

    await user.click(standingsTab);

    expect(standingsTab).toHaveAttribute('aria-selected', 'true');
    expect(
      screen.getByText('記録済みのスコアはまだありません'),
    ).toBeInTheDocument();

    const rows = screen.getAllByTestId(/^standings-row-/);

    expect(rows).toHaveLength(8);
    expect(rows[0]).toHaveTextContent('#1');
    expect(rows[0]).toHaveTextContent('メンバー 1');
    expect(rows[7]).toHaveTextContent('#8');
    expect(rows[7]).toHaveTextContent('メンバー 8');
  });

  it('syncs active tab when opened with initialTab="standings" and invokes optional footer callbacks', async () => {
    const user = userEvent.setup();
    const onOpenShare = vi.fn();
    const onReshuffle = vi.fn();

    const { rerender } = render(
      <AnalyticsSheet
        open={false}
        onOpenChange={vi.fn()}
        initialTab="fairness"
        onOpenShare={onOpenShare}
        onReshuffle={onReshuffle}
      />,
    );

    rerender(
      <AnalyticsSheet
        open={true}
        onOpenChange={vi.fn()}
        initialTab="standings"
        onOpenShare={onOpenShare}
        onReshuffle={onReshuffle}
      />,
    );

    const standingsTab = screen.getByRole('tab', { name: '戦績・履歴' });
    const fairnessTab = screen.getByRole('tab', { name: '公平性チェック' });

    expect(standingsTab).toHaveAttribute('aria-selected', 'true');
    expect(screen.getByRole('heading', { name: '順位表' })).toBeInTheDocument();

    standingsTab.focus();
    await user.keyboard('{ArrowLeft}');
    expect(fairnessTab).toHaveAttribute('aria-selected', 'true');
    expect(fairnessTab).toHaveFocus();

    await user.keyboard('{ArrowRight}');
    expect(standingsTab).toHaveAttribute('aria-selected', 'true');
    expect(standingsTab).toHaveFocus();

    await user.click(screen.getByRole('button', { name: 'QRコードで共有' }));
    await user.click(
      screen.getByRole('button', { name: '残り試合を再シャッフル' }),
    );

    expect(onOpenShare).toHaveBeenCalledTimes(1);
    expect(onReshuffle).toHaveBeenCalledTimes(1);
  });

  it('sorts standings by wins desc, pointDiff desc, winRate desc, completedMatches desc, and player number asc', () => {
    const players: Player[] = [
      { id: 'p1', number: 1, name: 'Alice', tier: 'A', active: true },
      { id: 'p2', number: 2, name: 'Bob', tier: 'B', active: true },
      { id: 'p3', number: 3, name: 'Charlie', tier: 'B', active: true },
      { id: 'p4', number: 4, name: 'Diana', tier: 'C', active: true },
      { id: 'p5', number: 5, name: 'Evan', tier: 'B', active: true },
      { id: 'p6', number: 6, name: 'Fiona', tier: 'B', active: true },
    ];

    const rounds: Round[] = [
      {
        roundIndex: 0,
        matches: [
          {
            matchId: 'r0-C1',
            courtId: 'C1',
            teamA: { playerIds: ['p1', 'p2'] },
            teamB: { playerIds: ['p3', 'p4'] },
            score: { teamAScore: 21, teamBScore: 10, updatedAt: 1 },
          },
        ],
        restingPlayerIds: ['p5', 'p6'],
      },
      {
        roundIndex: 1,
        matches: [
          {
            matchId: 'r1-C1',
            courtId: 'C1',
            teamA: { playerIds: ['p1', 'p5'] },
            teamB: { playerIds: ['p3', 'p6'] },
            score: { teamAScore: 21, teamBScore: 19, updatedAt: 2 },
          },
        ],
        restingPlayerIds: ['p2', 'p4'],
      },
      {
        roundIndex: 2,
        matches: [
          {
            matchId: 'r2-C1',
            courtId: 'C1',
            teamA: { playerIds: ['p2', 'p6'] },
            teamB: { playerIds: ['p4', 'p5'] },
            score: { teamAScore: 21, teamBScore: 15, updatedAt: 3 },
          },
        ],
        restingPlayerIds: ['p1', 'p3'],
      },
    ];

    useSessionStore.setState({
      players,
      rounds,
      config: {
        mode: 'doubles',
        courtIds: ['C1'],
        targetRounds: 3,
        timerSeconds: 600,
        balanceTiers: false,
        seed: 1,
      },
    });

    render(
      <AnalyticsSheet
        open={true}
        onOpenChange={vi.fn()}
        initialTab="standings"
      />,
    );

    const recordHeader = screen.getByRole('columnheader', { name: '勝敗' });

    expect(recordHeader).toBeInTheDocument();
    expect(recordHeader).not.toHaveAttribute('title');
    expect(
      screen.queryByRole('columnheader', { name: '勝敗分' }),
    ).not.toBeInTheDocument();

    const rows = screen.getAllByTestId(/^standings-row-/);
    const orderedIds = rows.map((row) => row.getAttribute('data-testid'));

    expect(orderedIds).toEqual([
      'standings-row-p2', // Bob: 2W, +17
      'standings-row-p1', // Alice: 2W, +13
      'standings-row-p6', // Fiona: 1W, +4
      'standings-row-p5', // Evan: 1W, -4
      'standings-row-p3', // Charlie: 0W, -13
      'standings-row-p4', // Diana: 0W, -17
    ]);

    expect(within(rows[0]!).getByText('#1')).toBeInTheDocument();
    expect(within(rows[0]!).getByText('2-0')).toBeInTheDocument();
    expect(within(rows[0]!).getByText('100%')).toBeInTheDocument();
    expect(within(rows[0]!).getByText('+17')).toBeInTheDocument();

    expect(within(rows[5]!).getByText('#6')).toBeInTheDocument();
    expect(within(rows[5]!).getByText('0-2')).toBeInTheDocument();
    expect(within(rows[5]!).getByText('0%')).toBeInTheDocument();
    expect(within(rows[5]!).getByText('-17')).toBeInTheDocument();
  });

  it('breaks wins and pointDiff ties using winRate desc, completedMatches desc, and player number asc', () => {
    const allPlayers: Player[] = [
      { id: 'p1', number: 1, name: 'No1', tier: 'B', active: true },
      { id: 'p2', number: 2, name: 'No2', tier: 'B', active: true },
      { id: 'p3', number: 3, name: 'No3', tier: 'B', active: true },
      { id: 'p4', number: 4, name: 'No4', tier: 'B', active: true },
      { id: 'p5', number: 5, name: 'No5', tier: 'B', active: true },
      { id: 'p6', number: 6, name: 'No6', tier: 'B', active: true },
      { id: 'p7', number: 7, name: 'No7', tier: 'B', active: true },
      { id: 'p8', number: 8, name: 'No8', tier: 'B', active: true },
    ];

    const rounds: Round[] = [
      {
        roundIndex: 0,
        matches: [
          {
            matchId: 'r0-C1',
            courtId: 'C1',
            teamA: { playerIds: ['p2'] },
            teamB: { playerIds: ['p1'] },
            score: { teamAScore: 21, teamBScore: 16, updatedAt: 1 },
          },
          {
            matchId: 'r0-C2',
            courtId: 'C2',
            teamA: { playerIds: ['p4'] },
            teamB: { playerIds: ['p3'] },
            score: { teamAScore: 21, teamBScore: 19, updatedAt: 1 },
          },
        ],
        restingPlayerIds: ['p5', 'p6', 'p7', 'p8'],
      },
      {
        roundIndex: 1,
        matches: [
          {
            matchId: 'r1-C1',
            courtId: 'C1',
            teamA: { playerIds: ['p5'] },
            teamB: { playerIds: ['p2'] },
            score: { teamAScore: 21, teamBScore: 18, updatedAt: 2 },
          },
          {
            matchId: 'r1-C2',
            courtId: 'C2',
            teamA: { playerIds: ['p6'] },
            teamB: { playerIds: ['p3'] },
            score: { teamAScore: 15, teamBScore: 15, updatedAt: 2 },
          },
        ],
        restingPlayerIds: ['p1', 'p4', 'p7', 'p8'],
      },
    ];

    useSessionStore.setState({
      players: allPlayers,
      rounds,
      config: {
        mode: 'singles',
        courtIds: ['C1', 'C2'],
        targetRounds: 2,
        timerSeconds: 600,
        balanceTiers: false,
        seed: 1,
      },
    });

    render(
      <AnalyticsSheet
        open={true}
        onOpenChange={vi.fn()}
        initialTab="standings"
      />,
    );

    const orderedIds = screen
      .getAllByTestId(/^standings-row-/)
      .map((row) => row.getAttribute('data-testid'));

    expect(orderedIds).toEqual([
      'standings-row-p5',
      'standings-row-p4',
      'standings-row-p2',
      'standings-row-p6',
      'standings-row-p7',
      'standings-row-p8',
      'standings-row-p3',
      'standings-row-p1',
    ]);
  });

  it('displays W-L-D records and switches header to 勝敗分 across all rows when any draw exists', () => {
    const players: Player[] = [
      { id: 'p1', number: 1, name: 'P1', tier: 'B', active: true },
      { id: 'p2', number: 2, name: 'P2', tier: 'B', active: true },
      { id: 'p3', number: 3, name: 'P3', tier: 'B', active: true },
      { id: 'p4', number: 4, name: 'P4', tier: 'B', active: true },
      { id: 'p5', number: 5, name: 'P5', tier: 'B', active: true },
      { id: 'p6', number: 6, name: 'P6', tier: 'B', active: true },
      { id: 'p7', number: 7, name: 'P7', tier: 'B', active: true },
    ];

    const rounds: Round[] = [
      {
        roundIndex: 0,
        matches: [
          {
            matchId: 'r0-C1',
            courtId: 'C1',
            teamA: { playerIds: ['p1', 'p2'] },
            teamB: { playerIds: ['p3', 'p4'] },
            score: { teamAScore: 21, teamBScore: 15, updatedAt: 1 },
          },
        ],
        restingPlayerIds: ['p5', 'p6', 'p7'],
      },
      {
        roundIndex: 1,
        matches: [
          {
            matchId: 'r1-C1',
            courtId: 'C1',
            teamA: { playerIds: ['p1', 'p5'] },
            teamB: { playerIds: ['p3', 'p6'] },
            score: { teamAScore: 15, teamBScore: 15, updatedAt: 2 },
          },
        ],
        restingPlayerIds: ['p2', 'p4', 'p7'],
      },
    ];

    useSessionStore.setState({
      players,
      rounds,
      config: {
        mode: 'doubles',
        courtIds: ['C1'],
        targetRounds: 2,
        timerSeconds: 600,
        balanceTiers: false,
        seed: 1,
      },
    });

    render(
      <AnalyticsSheet
        open={true}
        onOpenChange={vi.fn()}
        initialTab="standings"
      />,
    );

    const recordHeader = screen.getByRole('columnheader', { name: '勝敗分' });

    expect(recordHeader).toBeInTheDocument();
    expect(recordHeader).toHaveAttribute('title', '勝-敗-引分');
    expect(
      screen.queryByRole('columnheader', { name: '勝敗' }),
    ).not.toBeInTheDocument();

    expect(getStandingCells('p1')).toEqual(['2', '1-0-1', '50%', '+6']);
    expect(getStandingCells('p2')).toEqual(['1', '1-0-0', '100%', '+6']);
    expect(getStandingCells('p5')).toEqual(['1', '0-0-1', '0%', '0']);
    expect(getStandingCells('p6')).toEqual(['1', '0-0-1', '0%', '0']);
    expect(getStandingCells('p3')).toEqual(['2', '0-1-1', '0%', '-6']);
    expect(getStandingCells('p4')).toEqual(['1', '0-1-0', '0%', '-6']);
    expect(getStandingCells('p7')).toEqual(['0', '0-0-0', '—', '0']);
  });

  it('reverts record column from 勝敗分 back to 勝敗 when a tied score is edited to a decisive score', async () => {
    const user = userEvent.setup();
    const players: Player[] = [
      { id: 'p1', number: 1, name: 'P1', tier: 'B', active: true },
      { id: 'p2', number: 2, name: 'P2', tier: 'B', active: true },
      { id: 'p3', number: 3, name: 'P3', tier: 'B', active: true },
      { id: 'p4', number: 4, name: 'P4', tier: 'B', active: true },
    ];

    const rounds: Round[] = [
      {
        roundIndex: 0,
        matches: [
          {
            matchId: 'r0-C1',
            courtId: 'C1',
            teamA: { playerIds: ['p1', 'p2'] },
            teamB: { playerIds: ['p3', 'p4'] },
            score: { teamAScore: 15, teamBScore: 15, updatedAt: 1 },
          },
        ],
        restingPlayerIds: [],
      },
    ];

    useSessionStore.setState({
      players,
      rounds,
      config: {
        mode: 'doubles',
        courtIds: ['C1'],
        targetRounds: 1,
        timerSeconds: 600,
        balanceTiers: false,
        seed: 1,
      },
    });

    render(
      <AnalyticsSheet
        open={true}
        onOpenChange={vi.fn()}
        initialTab="standings"
      />,
    );

    const drawHeader = screen.getByRole('columnheader', { name: '勝敗分' });

    expect(drawHeader).toHaveAttribute('title', '勝-敗-引分');
    expect(getStandingCells('p1')).toEqual(['1', '0-0-1', '0%', '0']);

    const matchCard = screen.getByTestId('completed-match-0-r0-C1');

    await user.click(
      within(matchCard).getByRole('button', { name: /スコア編集/ }),
    );

    const scoreDialog = screen
      .getByRole('heading', { name: '第1コート スコア入力' })
      .closest('[role="dialog"]');

    expect(scoreDialog).toBeInstanceOf(HTMLElement);

    if (!(scoreDialog instanceof HTMLElement)) {
      throw new Error('Expected ScoreEntryModal dialog element');
    }

    const teamAInput = within(scoreDialog).getByLabelText('上段');

    await user.clear(teamAInput);
    await user.type(teamAInput, '21');
    await user.click(within(scoreDialog).getByRole('button', { name: '保存' }));

    expect(
      screen.queryByRole('heading', { name: '第1コート スコア入力' }),
    ).not.toBeInTheDocument();

    const winLossHeader = screen.getByRole('columnheader', { name: '勝敗' });

    expect(winLossHeader).toBeInTheDocument();
    expect(winLossHeader).not.toHaveAttribute('title');
    expect(
      screen.queryByRole('columnheader', { name: '勝敗分' }),
    ).not.toBeInTheDocument();

    expect(getStandingCells('p1')).toEqual(['1', '1-0', '100%', '+6']);
    expect(getStandingCells('p3')).toEqual(['1', '0-1', '0%', '-6']);
  });

  it('reverts record column from 勝敗分 back to 勝敗 and resets rows when a tied score is cleared via スコア削除', async () => {
    const user = userEvent.setup();
    const players: Player[] = [
      { id: 'p1', number: 1, name: 'P1', tier: 'B', active: true },
      { id: 'p2', number: 2, name: 'P2', tier: 'B', active: true },
      { id: 'p3', number: 3, name: 'P3', tier: 'B', active: true },
      { id: 'p4', number: 4, name: 'P4', tier: 'B', active: true },
    ];

    const rounds: Round[] = [
      {
        roundIndex: 0,
        matches: [
          {
            matchId: 'r0-C1',
            courtId: 'C1',
            teamA: { playerIds: ['p1', 'p2'] },
            teamB: { playerIds: ['p3', 'p4'] },
            score: { teamAScore: 15, teamBScore: 15, updatedAt: 1 },
          },
        ],
        restingPlayerIds: [],
      },
    ];

    useSessionStore.setState({
      players,
      rounds,
      config: {
        mode: 'doubles',
        courtIds: ['C1'],
        targetRounds: 1,
        timerSeconds: 600,
        balanceTiers: false,
        seed: 1,
      },
    });

    render(
      <AnalyticsSheet
        open={true}
        onOpenChange={vi.fn()}
        initialTab="standings"
      />,
    );

    const drawHeader = screen.getByRole('columnheader', { name: '勝敗分' });

    expect(drawHeader).toHaveAttribute('title', '勝-敗-引分');
    expect(getStandingCells('p1')).toEqual(['1', '0-0-1', '0%', '0']);

    const matchCard = screen.getByTestId('completed-match-0-r0-C1');

    await user.click(
      within(matchCard).getByRole('button', { name: /スコア編集/ }),
    );

    const scoreDialog = screen
      .getByRole('heading', { name: '第1コート スコア入力' })
      .closest('[role="dialog"]');

    expect(scoreDialog).toBeInstanceOf(HTMLElement);

    if (!(scoreDialog instanceof HTMLElement)) {
      throw new Error('Expected ScoreEntryModal dialog element');
    }

    await user.click(
      within(scoreDialog).getByRole('button', { name: 'スコア削除' }),
    );

    expect(
      useSessionStore.getState().rounds[0]?.matches[0]?.score,
    ).toBeUndefined();
    expect(
      screen.queryByRole('heading', { name: '第1コート スコア入力' }),
    ).not.toBeInTheDocument();
    expect(
      screen.getByText('記録済みのスコアはまだありません'),
    ).toBeInTheDocument();

    const winLossHeader = screen.getByRole('columnheader', { name: '勝敗' });

    expect(winLossHeader).toBeInTheDocument();
    expect(winLossHeader).not.toHaveAttribute('title');
    expect(
      screen.queryByRole('columnheader', { name: '勝敗分' }),
    ).not.toBeInTheDocument();

    for (const playerId of ['p1', 'p2', 'p3', 'p4']) {
      expect(getStandingCells(playerId)).toEqual(['0', '0-0', '—', '0']);
    }

    await waitFor(() => {
      expect(screen.getByRole('tab', { name: '戦績・履歴' })).toHaveFocus();
    });
  });

  it('includes inactive players when determining 勝敗分 draw column mode', () => {
    const players: Player[] = [
      { id: 'p1', number: 1, name: 'P1', tier: 'B', active: false },
      { id: 'p2', number: 2, name: 'P2', tier: 'B', active: false },
      { id: 'p3', number: 3, name: 'P3', tier: 'B', active: true },
      { id: 'p4', number: 4, name: 'P4', tier: 'B', active: true },
    ];

    const rounds: Round[] = [
      {
        roundIndex: 0,
        matches: [
          {
            matchId: 'r0-C1',
            courtId: 'C1',
            teamA: { playerIds: ['p1'] },
            teamB: { playerIds: ['p2'] },
            score: { teamAScore: 15, teamBScore: 15, updatedAt: 1 },
          },
        ],
        restingPlayerIds: ['p3', 'p4'],
      },
      {
        roundIndex: 1,
        matches: [
          {
            matchId: 'r1-C1',
            courtId: 'C1',
            teamA: { playerIds: ['p3'] },
            teamB: { playerIds: ['p4'] },
            score: { teamAScore: 21, teamBScore: 10, updatedAt: 2 },
          },
        ],
        restingPlayerIds: [],
      },
    ];

    useSessionStore.setState({
      players,
      rounds,
      config: {
        mode: 'singles',
        courtIds: ['C1'],
        targetRounds: 2,
        timerSeconds: 600,
        balanceTiers: false,
        seed: 1,
      },
    });

    render(
      <AnalyticsSheet
        open={true}
        onOpenChange={vi.fn()}
        initialTab="standings"
      />,
    );

    const recordHeader = screen.getByRole('columnheader', { name: '勝敗分' });

    expect(recordHeader).toBeInTheDocument();
    expect(recordHeader).toHaveAttribute('title', '勝-敗-引分');
    expect(
      screen.queryByRole('columnheader', { name: '勝敗' }),
    ).not.toBeInTheDocument();

    expect(
      within(screen.getByTestId('standings-row-p1')).getByText('休憩中'),
    ).toBeInTheDocument();
    expect(
      within(screen.getByTestId('standings-row-p2')).getByText('休憩中'),
    ).toBeInTheDocument();
    expect(getStandingCells('p1')).toEqual(['1', '0-0-1', '0%', '0']);
    expect(getStandingCells('p2')).toEqual(['1', '0-0-1', '0%', '0']);
    expect(getStandingCells('p3')).toEqual(['1', '1-0-0', '100%', '+11']);
    expect(getStandingCells('p4')).toEqual(['1', '0-1-0', '0%', '-11']);
  });

  it('renders completed matches with formatted court names and updates or clears scores via ScoreEntryModal', async () => {
    const user = userEvent.setup();

    useSessionStore.getState().updateSetup({
      playerCount: 4,
      courtCount: 1,
      targetRounds: 3,
    });

    const firstMatch = useSessionStore.getState().rounds[0]?.matches[0];

    expect(firstMatch).toBeDefined();

    if (!firstMatch) {
      return;
    }

    useSessionStore.getState().recordMatchScore(0, firstMatch.matchId, 21, 14);

    render(
      <AnalyticsSheet
        open={true}
        onOpenChange={vi.fn()}
        initialTab="standings"
      />,
    );

    const matchCard = screen.getByTestId(
      `completed-match-0-${firstMatch.matchId}`,
    );

    expect(within(matchCard).getByText('第1コート')).toBeInTheDocument();
    expect(within(matchCard).getByText('第1試合')).toBeInTheDocument();
    expect(within(matchCard).getByText('21')).toBeInTheDocument();
    expect(within(matchCard).getByText('14')).toBeInTheDocument();

    const editBtn = within(matchCard).getByRole('button', {
      name: /スコア編集/,
    });

    await user.click(editBtn);

    const scoreHeading = screen.getByRole('heading', {
      name: '第1コート スコア入力',
    });
    const scoreDialog = scoreHeading.closest('[role="dialog"]');

    expect(scoreDialog).toBeInstanceOf(HTMLElement);

    if (!(scoreDialog instanceof HTMLElement)) {
      throw new Error('Expected ScoreEntryModal dialog element');
    }

    const teamAInput = within(scoreDialog).getByLabelText('上段');
    const teamBInput = within(scoreDialog).getByLabelText('下段');
    const saveButton = within(scoreDialog).getByRole('button', {
      name: '保存',
    });

    expect(teamAInput).toHaveAttribute('max', String(MAX_SCORE_VALUE));
    expect(teamBInput).toHaveAttribute('max', String(MAX_SCORE_VALUE));

    await user.clear(teamAInput);
    await user.type(teamAInput, String(MAX_SCORE_VALUE + 1));

    expect(saveButton).toBeDisabled();

    await user.clear(teamAInput);
    await user.type(teamAInput, '18');
    await user.clear(teamBInput);
    await user.type(teamBInput, '21');

    expect(saveButton).toBeEnabled();

    await user.click(saveButton);

    expect(
      screen.queryByRole('heading', { name: '第1コート スコア入力' }),
    ).not.toBeInTheDocument();

    const updatedScore =
      useSessionStore.getState().rounds[0]?.matches[0]?.score;

    expect(updatedScore?.teamAScore).toBe(18);
    expect(updatedScore?.teamBScore).toBe(21);

    const updatedCard = screen.getByTestId(
      `completed-match-0-${firstMatch.matchId}`,
    );

    expect(within(updatedCard).getByText('18')).toBeInTheDocument();
    expect(within(updatedCard).getByText('21')).toBeInTheDocument();

    const updatedEditBtn = within(updatedCard).getByRole('button', {
      name: /スコア編集/,
    });

    await waitFor(() => {
      expect(updatedEditBtn).toHaveFocus();
    });

    await user.click(updatedEditBtn);
    const reopenDialog = screen
      .getByRole('heading', { name: '第1コート スコア入力' })
      .closest('[role="dialog"]');

    expect(reopenDialog).toBeInstanceOf(HTMLElement);

    if (!(reopenDialog instanceof HTMLElement)) {
      throw new Error('Expected ScoreEntryModal dialog element');
    }

    await user.click(
      within(reopenDialog).getByRole('button', { name: 'スコア削除' }),
    );

    expect(
      useSessionStore.getState().rounds[0]?.matches[0]?.score,
    ).toBeUndefined();
    expect(
      screen.getByText('記録済みのスコアはまだありません'),
    ).toBeInTheDocument();
    await waitFor(() => {
      expect(screen.getByRole('tab', { name: '戦績・履歴' })).toHaveFocus();
    });
  });

  it('displays healthy fairness metrics, opponent variety, and per-player games/rests bars', () => {
    useSessionStore.getState().updateSetup({
      playerCount: 5,
      courtCount: 1,
      targetRounds: 5,
    });

    render(<AnalyticsSheet open={true} onOpenChange={vi.fn()} />);

    expect(screen.getByTestId('fairness-health-pill')).toHaveTextContent(
      'バランス良好',
    );
    expect(screen.getByText('4〜4試合')).toBeInTheDocument();
    expect(screen.getByText('100%')).toBeInTheDocument();
    expect(screen.getByText('10/10組')).toBeInTheDocument();
    expect(screen.getByText('なし')).toBeInTheDocument();
    expect(
      screen.getByRole('heading', { name: '出場・休憩バランス' }),
    ).toBeInTheDocument();

    const opponentCard = screen.getByTestId('fairness-opponent-variety');

    expect(
      within(opponentCard).getByText('対戦相手の分散'),
    ).toBeInTheDocument();
    expect(within(opponentCard).getByText('10/10')).toBeInTheDocument();

    const playerBars = screen.getAllByTestId(/^fairness-player-bar-/);

    expect(playerBars).toHaveLength(5);
    expect(playerBars[0]).toHaveTextContent('#1');
    expect(playerBars[0]).not.toHaveTextContent('メンバー 1');
    expect(playerBars[0]).toHaveTextContent('4試合 / 1休');
    expect(
      within(playerBars[0]!).getByRole('img', {
        name: '#1 メンバー 1: 4試合 / 1休',
      }),
    ).toBeInTheDocument();
  });

  it('displays adjusted gamesSpread and raw games range when a late joiner has gamesOffset', () => {
    const players: Player[] = [
      { id: 'p1', number: 1, name: 'P1', tier: 'B', active: true },
      { id: 'p2', number: 2, name: 'P2', tier: 'B', active: true },
      { id: 'p3', number: 3, name: 'P3', tier: 'B', active: true },
      { id: 'p4', number: 4, name: 'P4', tier: 'B', active: true },
      {
        id: 'p5',
        number: 5,
        name: 'LateJoiner',
        tier: 'B',
        active: true,
        joinedAtRound: 3,
        gamesOffset: 3,
      },
    ];

    const rounds: Round[] = [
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
        restingPlayerIds: [],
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
        restingPlayerIds: [],
      },
      {
        roundIndex: 2,
        matches: [
          {
            matchId: 'r2-C1',
            courtId: 'C1',
            teamA: { playerIds: ['p1', 'p4'] },
            teamB: { playerIds: ['p2', 'p3'] },
          },
        ],
        restingPlayerIds: [],
      },
      {
        roundIndex: 3,
        matches: [
          {
            matchId: 'r3-C1',
            courtId: 'C1',
            teamA: { playerIds: ['p2', 'p5'] },
            teamB: { playerIds: ['p1', 'p3'] },
          },
        ],
        restingPlayerIds: ['p4'],
      },
    ];

    useSessionStore.setState({
      players,
      rounds,
      config: {
        mode: 'doubles',
        courtIds: ['C1'],
        targetRounds: 4,
        timerSeconds: 600,
        balanceTiers: false,
        seed: 1,
      },
    });

    render(<AnalyticsSheet open={true} onOpenChange={vi.fn()} />);

    expect(screen.getByTestId('fairness-health-pill')).toHaveTextContent(
      'バランス良好',
    );
    const spreadCard = screen.getByText('試合数差').closest('div');

    expect(spreadCard).not.toBeNull();
    expect(spreadCard).toHaveTextContent('1');
    expect(spreadCard).toHaveTextContent('補正済');
    expect(spreadCard).toHaveTextContent('実出場 1〜4試合');
  });

  it('flags 要確認 fairness state on duplicates or excessive sit-outs and renders placeholders in singles', () => {
    useSessionStore.getState().updateSetup({
      mode: 'singles',
      playerCount: 4,
      courtCount: 1,
      targetRounds: 6,
    });

    const singlesView = render(
      <AnalyticsSheet open={true} onOpenChange={vi.fn()} />,
    );

    expect(screen.getByText('6/6')).toBeInTheDocument();
    expect(screen.getAllByText('—').length).toBeGreaterThanOrEqual(2);

    singlesView.unmount();

    const players5: Player[] = [
      { id: 'p1', number: 1, name: 'P1', tier: 'B', active: true },
      { id: 'p2', number: 2, name: 'P2', tier: 'B', active: true },
      { id: 'p3', number: 3, name: 'P3', tier: 'B', active: true },
      { id: 'p4', number: 4, name: 'P4', tier: 'B', active: true },
      { id: 'p5', number: 5, name: 'P5', tier: 'B', active: true },
    ];

    useSessionStore.setState({
      players: players5,
      config: {
        mode: 'doubles',
        courtIds: ['C1'],
        targetRounds: 2,
        timerSeconds: 600,
        balanceTiers: false,
        seed: 1,
      },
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

    render(<AnalyticsSheet open={true} onOpenChange={vi.fn()} />);

    expect(screen.getByTestId('fairness-health-pill')).toHaveTextContent(
      '要確認',
    );
    const maxRestCard = screen.getByText('最大連続休憩').parentElement;

    expect(maxRestCard).not.toBeNull();

    if (!maxRestCard) {
      return;
    }

    expect(within(maxRestCard).getByText('2回')).toHaveClass('text-danger');
    expect(within(maxRestCard).getByText('上限 1回')).toBeInTheDocument();
  });
});
