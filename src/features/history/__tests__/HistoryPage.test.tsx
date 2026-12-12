import { cleanup, render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { MAX_SCORE_VALUE, type Player, type Round } from '@/domain';
import { createInitialSessionState, useSessionStore } from '@/state';
import { HistoryPage } from '../HistoryPage';

function resetStore() {
  localStorage.clear();
  useSessionStore.setState({
    ...createInitialSessionState(),
  });
}

describe('HistoryPage', () => {
  afterEach(() => {
    cleanup();
  });

  beforeEach(() => {
    resetStore();
  });

  it('renders single h1 and empty completed-matches state when 0 scores are recorded', () => {
    render(<HistoryPage />);

    const headings = screen.getAllByRole('heading', { level: 1 });

    expect(headings).toHaveLength(1);
    expect(headings[0]).toHaveTextContent('成績・履歴');

    expect(
      screen.getByText('記録済みのスコアはまだありません'),
    ).toBeInTheDocument();

    const rows = screen.getAllByTestId(/^standings-row-/);

    expect(rows).toHaveLength(8);
    expect(rows[0]).toHaveTextContent('#1');
    expect(rows[0]).toHaveTextContent('Player 1');
    expect(rows[7]).toHaveTextContent('#8');
    expect(rows[7]).toHaveTextContent('Player 8');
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

    // Expected standings (Bob +17 breaks the 2W-0L tie ahead of Alice +13):
    // #1 Bob 2W-0L (+17), #2 Alice 2W-0L (+13), #3 Fiona 1W-1L (+4),
    // #4 Evan 1W-1L (-4), #5 Charlie 0W-2L (-13), #6 Diana 0W-2L (-17)
    const rounds: Round[] = [
      {
        roundIndex: 0,
        matches: [
          {
            matchId: 'r0-C2',
            courtId: 'C2',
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
            matchId: 'r1-C2',
            courtId: 'C2',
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
            matchId: 'r2-C2',
            courtId: 'C2',
            teamA: { playerIds: ['p2', 'p6'] },
            teamB: { playerIds: ['p4', 'p5'] },
            score: { teamAScore: 21, teamBScore: 15, updatedAt: 3 },
          },
        ],
        restingPlayerIds: ['p1', 'p3'],
      },
    ];

    useSessionStore.setState({
      locale: 'en',
      players,
      rounds,
      config: {
        mode: 'doubles',
        courtIds: ['C2'],
        targetRounds: 3,
        timerSeconds: 600,
        balanceTiers: false,
        seed: 1,
      },
    });

    render(<HistoryPage />);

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
    const players: Player[] = [
      { id: 'p1', number: 1, name: 'No1', tier: 'B', active: true },
      { id: 'p2', number: 2, name: 'No2', tier: 'B', active: true },
      { id: 'p3', number: 3, name: 'No3', tier: 'B', active: true },
      { id: 'p4', number: 4, name: 'No4', tier: 'B', active: true },
      { id: 'p5', number: 5, name: 'No5', tier: 'B', active: true },
      { id: 'p6', number: 6, name: 'No6', tier: 'B', active: true },
    ];

    // Singles fixture exercising the full tie-breaker chain:
    // - p4 (1W-0L, +2, 100%) vs p2 (1W-1L, +2, 50%): broken by winRate desc
    // - p6 (0W-0L-1D, 0 diff, 1MP) vs p7 (0W, 0 diff, 0MP): broken by completedMatches desc
    // - p7 vs p8 (both 0W, 0 diff, 0MP): broken by player.number asc
    const allPlayers: Player[] = [
      ...players,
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
      locale: 'en',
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

    render(<HistoryPage />);

    const orderedIds = screen
      .getAllByTestId(/^standings-row-/)
      .map((row) => row.getAttribute('data-testid'));

    expect(orderedIds).toEqual([
      'standings-row-p5', // 1W, +3
      'standings-row-p4', // 1W, +2, 100%
      'standings-row-p2', // 1W, +2, 50%
      'standings-row-p6', // 0W, 0 diff, 0%, 1MP
      'standings-row-p7', // 0W, 0 diff, 0%, 0MP, #7
      'standings-row-p8', // 0W, 0 diff, 0%, 0MP, #8
      'standings-row-p3', // 0W, -2
      'standings-row-p1', // 0W, -5
    ]);
  });

  it('renders completed matches with real courtId and updates or clears scores via modal', async () => {
    const user = userEvent.setup();

    useSessionStore.getState().updateSetup({
      playerCount: 4,
      courtIds: ['C4'],
      targetRounds: 3,
    });
    useSessionStore.getState().setLocale('en');

    const firstMatch = useSessionStore.getState().rounds[0]?.matches[0];

    expect(firstMatch).toBeDefined();

    if (!firstMatch) {
      return;
    }

    useSessionStore.getState().recordMatchScore(0, firstMatch.matchId, 21, 14);

    render(<HistoryPage />);

    const matchCard = screen.getByTestId(
      `completed-match-0-${firstMatch.matchId}`,
    );

    expect(within(matchCard).getByText('C4')).toBeInTheDocument();
    expect(within(matchCard).getByText('Round 1')).toBeInTheDocument();
    expect(within(matchCard).getByText('21')).toBeInTheDocument();
    expect(within(matchCard).getByText('14')).toBeInTheDocument();

    const editBtn = within(matchCard).getByRole('button', {
      name: /Edit Score/i,
    });

    await user.click(editBtn);

    const dialog = screen.getByRole('dialog');

    expect(
      within(dialog).getByRole('heading', { name: 'C4 Score' }),
    ).toBeInTheDocument();

    const teamAInput = within(dialog).getByLabelText('Team A');
    const teamBInput = within(dialog).getByLabelText('Team B');
    const saveButton = within(dialog).getByRole('button', {
      name: 'Save Score',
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

    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();

    const updatedScore =
      useSessionStore.getState().rounds[0]?.matches[0]?.score;

    expect(updatedScore?.teamAScore).toBe(18);
    expect(updatedScore?.teamBScore).toBe(21);

    const updatedCard = screen.getByTestId(
      `completed-match-0-${firstMatch.matchId}`,
    );

    expect(within(updatedCard).getByText('18')).toBeInTheDocument();
    expect(within(updatedCard).getByText('21')).toBeInTheDocument();

    await user.click(
      within(updatedCard).getByRole('button', { name: /Edit Score/i }),
    );
    const reopenDialog = screen.getByRole('dialog');

    await user.click(
      within(reopenDialog).getByRole('button', { name: 'Clear Score' }),
    );

    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    expect(
      useSessionStore.getState().rounds[0]?.matches[0]?.score,
    ).toBeUndefined();
    expect(
      screen.getByText('No recorded match scores yet'),
    ).toBeInTheDocument();
  });

  it('displays healthy fairness audit metrics and per-player games/rests bar chart', () => {
    useSessionStore.getState().updateSetup({
      playerCount: 5,
      courtIds: ['C1'],
      targetRounds: 5,
    });
    useSessionStore.getState().setLocale('en');

    render(<HistoryPage />);

    const fairnessSection = screen
      .getByRole('heading', { name: 'Fairness Audit' })
      .closest('section');

    expect(fairnessSection).not.toBeNull();

    if (!fairnessSection) {
      return;
    }

    expect(
      within(fairnessSection).getByTestId('fairness-health-pill'),
    ).toHaveTextContent('Balanced');
    expect(
      within(fairnessSection).getByText(
        'Scope: 5 rounds (incl. join/break offsets)',
      ),
    ).toBeInTheDocument();
    expect(within(fairnessSection).getByText('4–4')).toBeInTheDocument();
    expect(within(fairnessSection).getByText('diff 0')).toBeInTheDocument();
    expect(within(fairnessSection).getByText('100%')).toBeInTheDocument();
    expect(within(fairnessSection).getByText('10/10')).toBeInTheDocument();
    expect(within(fairnessSection).getByText('None')).toBeInTheDocument();
    expect(
      within(fairnessSection).getByText('Games & Rests by Player'),
    ).toBeInTheDocument();
    expect(within(fairnessSection).getByText('Games')).toBeInTheDocument();
    expect(within(fairnessSection).getByText('Rests')).toBeInTheDocument();
    expect(screen.getByText('5 rounds total')).toBeInTheDocument();

    const playerBars = within(fairnessSection).getAllByTestId(
      /^fairness-player-bar-/,
    );

    expect(playerBars).toHaveLength(5);
    expect(playerBars[0]).toHaveTextContent('Player 1');
    expect(playerBars[0]).toHaveTextContent('4 matches · 1 rest');
  });

  it('displays adjusted spread label and Balanced pill when a late joiner has gamesOffset', () => {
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
      locale: 'en',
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

    render(<HistoryPage />);

    const fairnessSection = screen
      .getByRole('heading', { name: 'Fairness Audit' })
      .closest('section');

    expect(fairnessSection).not.toBeNull();

    if (!fairnessSection) {
      return;
    }

    // Raw games are 1..4 (p5=1, p2/p3/p4=3..4), but with p5 gamesOffset=3 -> effective spread <= 1
    expect(
      within(fairnessSection).getByTestId('fairness-health-pill'),
    ).toHaveTextContent('Balanced');
    expect(within(fairnessSection).getByText('1–4')).toBeInTheDocument();
    expect(
      within(fairnessSection).getByText('adj. diff 1'),
    ).toBeInTheDocument();
    expect(
      within(fairnessSection).getByText(
        'Scope: 4 rounds (incl. join/break offsets)',
      ),
    ).toBeInTheDocument();
  });

  it('flags needs-attention fairness state when duplicates or back-to-back repeats exist', () => {
    const players: Player[] = [
      { id: 'p1', number: 1, name: 'P1', tier: 'B', active: true },
      { id: 'p2', number: 2, name: 'P2', tier: 'B', active: true },
      { id: 'p3', number: 3, name: 'P3', tier: 'B', active: true },
      { id: 'p4', number: 4, name: 'P4', tier: 'B', active: true },
    ];

    const brokenRounds: Round[] = [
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
            teamA: { playerIds: ['p1', 'p2'] },
            teamB: { playerIds: ['p3', 'p4'] },
          },
        ],
        restingPlayerIds: ['p4'],
      },
    ];

    useSessionStore.setState({
      locale: 'en',
      players,
      rounds: brokenRounds,
      config: {
        mode: 'doubles',
        courtIds: ['C1'],
        targetRounds: 2,
        timerSeconds: 600,
        balanceTiers: false,
        seed: 1,
      },
    });

    render(<HistoryPage />);

    expect(screen.getByTestId('fairness-health-pill')).toHaveTextContent(
      'Needs Attention',
    );
    expect(screen.getByText('Detected')).toBeInTheDocument();
  });

  it('supports score stepper buttons, break player badges, and Japanese copy', async () => {
    const user = userEvent.setup();

    useSessionStore.getState().updateSetup({
      playerCount: 5,
      courtIds: ['C1'],
      targetRounds: 3,
    });
    useSessionStore.getState().togglePlayerActive('p5');

    const match = useSessionStore.getState().rounds[0]?.matches[0];

    expect(match).toBeDefined();

    if (!match) {
      return;
    }

    useSessionStore.getState().recordMatchScore(0, match.matchId, 20, 18);

    render(<HistoryPage />);

    expect(screen.getAllByText('休憩中').length).toBeGreaterThanOrEqual(1);
    expect(screen.getByText('均等良好')).toBeInTheDocument();
    expect(screen.getByText('なし')).toBeInTheDocument();
    expect(screen.getByText('全3ラウンド編成')).toBeInTheDocument();
    expect(
      screen.getByText('対象: 全3ラウンド（途中参加・復帰補正含む）'),
    ).toBeInTheDocument();
    expect(
      screen.getByText('プレイヤー別 試合数 / 休憩数'),
    ).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: /スコア編集/ }));

    const dialog = screen.getByRole('dialog');

    await user.click(
      within(dialog).getByRole('button', { name: 'チームA +1' }),
    );
    await user.click(
      within(dialog).getByRole('button', { name: 'チームB -1' }),
    );
    await user.click(within(dialog).getByRole('button', { name: '保存' }));

    const updated = useSessionStore.getState().rounds[0]?.matches[0]?.score;

    expect(updated?.teamAScore).toBe(21);
    expect(updated?.teamBScore).toBe(17);
  });

  it('displays Balanced health pill and opponent variety metrics for 8-player 1-court doubles rotation', () => {
    useSessionStore.getState().updateSetup({
      playerCount: 8,
      courtIds: ['C1'],
      targetRounds: 10,
    });
    useSessionStore.getState().setLocale('en');

    render(<HistoryPage />);

    const fairnessSection = screen
      .getByRole('heading', { name: 'Fairness Audit' })
      .closest('section');

    expect(fairnessSection).not.toBeNull();

    if (!fairnessSection) {
      return;
    }

    expect(
      within(fairnessSection).getByTestId('fairness-health-pill'),
    ).toHaveTextContent('Balanced');
    expect(within(fairnessSection).getByText('limit 2')).toBeInTheDocument();

    const opponentCard = within(fairnessSection).getByTestId(
      'fairness-opponent-variety',
    );

    expect(
      within(opponentCard).getByText('Opponent Variety'),
    ).toBeInTheDocument();
    expect(within(opponentCard).getByText('28 / 28')).toBeInTheDocument();
    expect(
      within(opponentCard).getByText(/100% cov · max \d+x/),
    ).toBeInTheDocument();
  });

  it('renders muted placeholders in singles and 0-round states and highlights excessive sit-outs', () => {
    useSessionStore.getState().updateSetup({
      mode: 'singles',
      playerCount: 4,
      courtIds: ['C1'],
      targetRounds: 6,
    });
    useSessionStore.getState().setLocale('en');

    const singlesView = render(<HistoryPage />);

    const singlesFairness = screen
      .getByRole('heading', { name: 'Fairness Audit' })
      .closest('section');

    expect(singlesFairness).not.toBeNull();

    if (!singlesFairness) {
      return;
    }

    expect(within(singlesFairness).getAllByText('—')).toHaveLength(2);
    expect(within(singlesFairness).getByText('6 / 6')).toBeInTheDocument();

    singlesView.unmount();

    useSessionStore.getState().updateSetup({
      mode: 'doubles',
      playerCount: 8,
      courtIds: [],
    });

    const emptyView = render(<HistoryPage />);

    const emptyFairness = screen
      .getByRole('heading', { name: 'Fairness Audit' })
      .closest('section');

    expect(emptyFairness).not.toBeNull();

    if (!emptyFairness) {
      return;
    }

    expect(within(emptyFairness).getAllByText('—')).toHaveLength(3);

    emptyView.unmount();

    const players5: Player[] = [
      { id: 'p1', number: 1, name: 'P1', tier: 'B', active: true },
      { id: 'p2', number: 2, name: 'P2', tier: 'B', active: true },
      { id: 'p3', number: 3, name: 'P3', tier: 'B', active: true },
      { id: 'p4', number: 4, name: 'P4', tier: 'B', active: true },
      { id: 'p5', number: 5, name: 'P5', tier: 'B', active: true },
    ];

    useSessionStore.setState({
      locale: 'en',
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

    render(<HistoryPage />);

    expect(screen.getByTestId('fairness-health-pill')).toHaveTextContent(
      'Needs Attention',
    );
    const maxRestCard = screen.getByText('Max Consec. Rest').parentElement;

    expect(maxRestCard).not.toBeNull();

    if (!maxRestCard) {
      return;
    }

    expect(within(maxRestCard).getByText('2')).toHaveClass('text-danger');
    expect(within(maxRestCard).getByText('limit 1')).toBeInTheDocument();
  });
});
