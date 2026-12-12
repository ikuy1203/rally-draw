import { MemoryRouter } from 'react-router';
import { act, cleanup, render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { MAX_SCORE_VALUE } from '@/domain';
import { unlockTimerAudio } from '@/shared/lib/timerAudio';
import {
  createInitialSessionState,
  getTranslations,
  useSessionStore,
} from '@/state';
import { MatchPage } from '../MatchPage';

vi.mock('@/shared/lib/timerAudio', () => ({
  unlockTimerAudio: vi.fn(),
}));

function renderMatchPage() {
  return render(
    <MemoryRouter>
      <MatchPage />
    </MemoryRouter>,
  );
}

describe('MatchPage', () => {
  const t = getTranslations('ja');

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

  it('renders a single h1 and real court IDs like C2 and C4 instead of synthetic Court 1', () => {
    useSessionStore.getState().updateSetup({
      playerCount: 8,
      courtIds: ['C4', 'C2'],
      targetRounds: 4,
    });

    renderMatchPage();

    const headings = screen.getAllByRole('heading', { level: 1 });

    expect(headings).toHaveLength(1);
    expect(headings[0]).toHaveTextContent(t.match.title);

    expect(screen.getByText('C2')).toBeInTheDocument();
    expect(screen.getByText('C4')).toBeInTheDocument();
    expect(screen.queryByText('Court 1')).not.toBeInTheDocument();
    expect(screen.queryByText('C1')).not.toBeInTheDocument();
  });

  it('lists resting players in WaitingQueueCard with consecutive rest and cumulative game badges', () => {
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

    const restingNames = round0.restingPlayerIds.map((id) => {
      const found = state.players.find((p) => p.id === id);

      if (!found) {
        throw new Error(`Missing player ${id}`);
      }

      return found.name;
    });

    renderMatchPage();

    const queueHeading = screen.getByRole('heading', {
      name: t.match.waitingQueueTitle,
    });
    const queueSection = queueHeading.closest('section');

    expect(queueSection).not.toBeNull();

    if (!queueSection) {
      throw new Error('Expected waiting queue section');
    }

    expect(
      within(queueSection).getByText(t.match.formatWaitingCount(2)),
    ).toBeInTheDocument();

    for (const name of restingNames) {
      expect(within(queueSection).getByText(name)).toBeInTheDocument();
    }

    expect(
      within(queueSection).getAllByText(t.match.formatConsecutiveRests(1)),
    ).toHaveLength(2);
    expect(
      within(queueSection).getAllByText(t.match.formatGamesPlayed(0)),
    ).toHaveLength(2);
  });

  it('progresses cleanly across 3 rounds in 4-player doubles and displays final round cue', async () => {
    const user = userEvent.setup();

    useSessionStore.getState().updateSetup({
      playerCount: 4,
      courtIds: ['C1'],
      targetRounds: 3,
    });

    renderMatchPage();

    const tabs = screen.getAllByRole('tab');
    const tabpanel = screen.getByRole('tabpanel');

    expect(tabs).toHaveLength(3);
    expect(tabs[0]).toHaveAttribute('id', 'round-tab-0');
    expect(tabs[0]).toHaveAttribute('aria-selected', 'true');
    expect(tabs[0]).toHaveAttribute('aria-controls', 'round-tabpanel');
    expect(tabs[0]).toHaveAttribute('tabIndex', '0');
    expect(tabs[0]).not.toHaveAttribute('aria-current');
    expect(tabs[1]).toHaveAttribute('tabIndex', '-1');
    expect(tabpanel).toHaveAttribute('id', 'round-tabpanel');
    expect(tabpanel).toHaveAttribute('aria-labelledby', 'round-tab-0');
    expect(
      screen.getByText(t.match.formatRoundStatus(1, 3)),
    ).toBeInTheDocument();

    const nextButton = screen.getByRole('button', { name: t.match.nextRound });
    const prevButton = screen.getByRole('button', { name: t.match.prevRound });

    expect(prevButton).toBeDisabled();
    expect(nextButton).toBeEnabled();

    await user.click(nextButton);

    expect(
      screen.getByText(t.match.formatRoundStatus(2, 3)),
    ).toBeInTheDocument();
    expect(screen.getByRole('tabpanel')).toHaveAttribute(
      'aria-labelledby',
      'round-tab-1',
    );
    expect(
      screen.queryByText(t.match.finalRoundReached),
    ).not.toBeInTheDocument();

    await user.click(nextButton);

    expect(
      screen.getByText(t.match.formatRoundStatus(3, 3)),
    ).toBeInTheDocument();
    expect(screen.getByRole('tabpanel')).toHaveAttribute(
      'aria-labelledby',
      'round-tab-2',
    );
    expect(screen.getByText(t.match.finalRoundReached)).toBeInTheDocument();
    expect(nextButton).toBeDisabled();

    await user.click(prevButton);

    expect(
      screen.getByText(t.match.formatRoundStatus(2, 3)),
    ).toBeInTheDocument();

    await user.click(
      screen.getByRole('button', { name: t.match.extendRounds }),
    );

    expect(screen.getAllByRole('tab')).toHaveLength(8);
  });

  it('supports WAI-ARIA keyboard navigation across round tabs (ArrowRight, ArrowLeft, Home, End)', async () => {
    const user = userEvent.setup();

    useSessionStore.getState().updateSetup({
      playerCount: 4,
      courtIds: ['C1'],
      targetRounds: 4,
    });

    renderMatchPage();

    const tabs = screen.getAllByRole('tab');

    expect(tabs).toHaveLength(4);
    tabs[0]?.focus();
    expect(tabs[0]).toHaveFocus();

    await user.keyboard('{ArrowRight}');
    expect(tabs[1]).toHaveAttribute('aria-selected', 'true');
    expect(tabs[1]).toHaveAttribute('tabIndex', '0');
    expect(tabs[0]).toHaveAttribute('tabIndex', '-1');
    expect(tabs[1]).toHaveFocus();
    expect(screen.getByRole('tabpanel')).toHaveAttribute(
      'aria-labelledby',
      'round-tab-1',
    );

    await user.keyboard('{End}');
    expect(tabs[3]).toHaveAttribute('aria-selected', 'true');
    expect(tabs[3]).toHaveFocus();
    expect(screen.getByRole('tabpanel')).toHaveAttribute(
      'aria-labelledby',
      'round-tab-3',
    );

    await user.keyboard('{ArrowLeft}');
    expect(tabs[2]).toHaveAttribute('aria-selected', 'true');
    expect(tabs[2]).toHaveFocus();

    await user.keyboard('{Home}');
    expect(tabs[0]).toHaveAttribute('aria-selected', 'true');
    expect(tabs[0]).toHaveFocus();
    expect(screen.getByRole('tabpanel')).toHaveAttribute(
      'aria-labelledby',
      'round-tab-0',
    );

    await user.keyboard('{ArrowLeft}');
    expect(tabs[3]).toHaveAttribute('aria-selected', 'true');
    expect(tabs[3]).toHaveFocus();

    await user.keyboard('{ArrowRight}');
    expect(tabs[0]).toHaveAttribute('aria-selected', 'true');
    expect(tabs[0]).toHaveFocus();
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
      screen.getByRole('button', { name: `C1 ${t.match.recordScore}` }),
    );

    expect(
      screen.getByRole('dialog', {
        name: t.match.formatScoreDialogTitle('C1'),
      }),
    ).toBeInTheDocument();

    await user.click(
      screen.getByRole('button', { name: `${t.match.teamA} 21` }),
    );

    const teamAInput = screen.getByLabelText(t.match.teamA);
    const teamBInput = screen.getByLabelText(t.match.teamB);
    const saveButton = screen.getByRole('button', { name: t.match.scoreSave });

    expect(teamAInput).toHaveAttribute('max', String(MAX_SCORE_VALUE));
    expect(teamBInput).toHaveAttribute('max', String(MAX_SCORE_VALUE));

    await user.clear(teamBInput);
    await user.type(teamBInput, String(MAX_SCORE_VALUE + 1));

    expect(saveButton).toBeDisabled();

    await user.clear(teamBInput);
    await user.type(teamBInput, '18');

    expect(saveButton).toBeEnabled();

    await user.click(saveButton);

    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    expect(screen.getByTestId('court-score-C1')).toHaveTextContent('21 - 18');

    const editButton = screen.getByRole('button', {
      name: `C1 ${t.match.editScore}`,
    });

    expect(editButton).toBeInTheDocument();

    await user.click(editButton);
    await user.click(screen.getByRole('button', { name: t.match.clearScore }));

    expect(screen.queryByTestId('court-score-C1')).not.toBeInTheDocument();
    expect(
      screen.getByRole('button', { name: `C1 ${t.match.recordScore}` }),
    ).toBeInTheDocument();
  });

  it('toggles player highlight across court pills and waiting queue', async () => {
    const user = userEvent.setup();

    useSessionStore.getState().updateSetup({
      playerCount: 10,
      courtIds: ['C1', 'C2'],
      targetRounds: 4,
    });

    const round0 = useSessionStore.getState().rounds[0];

    if (!round0) {
      throw new Error('Expected round 0');
    }

    const firstCourtPlayerId = round0.matches[0]?.teamA.playerIds[0];
    const targetPlayer = useSessionStore
      .getState()
      .players.find((p) => p.id === firstCourtPlayerId);

    if (!targetPlayer) {
      throw new Error('Expected court player');
    }

    renderMatchPage();

    const playerPill = screen.getByRole('button', {
      name: new RegExp(`^${targetPlayer.name}(?:\\s|$)`),
    });

    expect(playerPill).toHaveAttribute('aria-pressed', 'false');

    await user.click(playerPill);

    expect(playerPill).toHaveAttribute('aria-pressed', 'true');
    expect(playerPill).toHaveAttribute('data-highlighted', 'true');

    const clearBtn = screen.getByRole('button', {
      name: new RegExp(t.match.clearHighlight),
    });

    await user.click(clearBtn);

    expect(playerPill).toHaveAttribute('aria-pressed', 'false');
    expect(playerPill).toHaveAttribute('data-highlighted', 'false');
  });

  it('reshuffles unscored rounds while preserving recorded scores', async () => {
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

    renderMatchPage();

    const seedBefore = useSessionStore.getState().config.seed;

    await user.click(screen.getByRole('button', { name: t.match.reshuffle }));

    const stateAfter = useSessionStore.getState();

    expect(stateAfter.config.seed).toBe(seedBefore + 1);
    expect(stateAfter.rounds[0]).toEqual(lockedRound0);
  });

  it('renders timer presets, start/pause toggle, and time-up banner at 00:00', async () => {
    const user = userEvent.setup();

    renderMatchPage();

    expect(screen.getByTestId('timer-display')).toHaveTextContent('10:00');

    await user.click(
      screen.getByRole('button', { name: t.match.timerPresets.m5 }),
    );

    expect(screen.getByTestId('timer-display')).toHaveTextContent('05:00');

    await user.click(screen.getByRole('button', { name: t.match.timerPlay }));

    expect(unlockTimerAudio).toHaveBeenCalledTimes(1);
    expect(useSessionStore.getState().timerRunning).toBe(true);

    const pauseButton = screen.getByRole('button', {
      name: t.match.timerPause,
    });

    expect(pauseButton).toBeInTheDocument();

    await user.click(pauseButton);

    expect(useSessionStore.getState().timerRunning).toBe(false);
    expect(unlockTimerAudio).toHaveBeenCalledTimes(1);

    await user.click(screen.getByRole('button', { name: t.match.timerPlay }));

    expect(useSessionStore.getState().timerRunning).toBe(true);
    expect(unlockTimerAudio).toHaveBeenCalledTimes(2);

    act(() => {
      useSessionStore.getState().tickTimer();
    });

    expect(screen.getByTestId('timer-display')).toHaveTextContent('04:59');

    act(() => {
      useSessionStore.getState().resetTimer(0);
    });

    expect(screen.getByTestId('timer-display')).toHaveTextContent('00:00');
    expect(screen.getByRole('alert')).toHaveTextContent(t.match.timeUpBanner);
  });

  it('renders empty state with /settings and /players links when 0 courts are selected', () => {
    useSessionStore.getState().updateSetup({
      courtIds: [],
    });

    renderMatchPage();

    expect(
      screen.getByRole('heading', { level: 1, name: t.match.title }),
    ).toBeInTheDocument();
    expect(screen.getByText(t.match.emptyTitle)).toBeInTheDocument();
    expect(screen.getByText(t.match.emptyDescription)).toBeInTheDocument();

    const setupLink = screen.getByRole('link', { name: t.match.goToSetupCta });
    const playersLink = screen.getByRole('link', {
      name: t.match.goToPlayersCta,
    });

    expect(setupLink).toHaveAttribute('href', '/settings');
    expect(playersLink).toHaveAttribute('href', '/players');
  });

  it('supports singles 1v1 court rendering and displays paused players in WaitingQueueCard', () => {
    useSessionStore.getState().updateSetup({
      mode: 'singles',
      playerCount: 3,
      courtIds: ['C1'],
      targetRounds: 3,
    });

    useSessionStore.getState().togglePlayerActive('p3');

    renderMatchPage();

    expect(screen.getByText(t.match.singlesBadge)).toBeInTheDocument();
    expect(screen.getAllByText(t.match.pausedBadge).length).toBeGreaterThan(0);
    expect(screen.getByText('Player 3')).toBeInTheDocument();
  });

  it('keeps locked scored rounds visible on /match even if courts are later cleared', () => {
    const firstMatch = useSessionStore.getState().rounds[0]?.matches[0];

    expect(firstMatch).toBeDefined();

    if (!firstMatch) {
      return;
    }

    useSessionStore.getState().recordMatchScore(0, firstMatch.matchId, 21, 14);
    useSessionStore.getState().updateSetup({ courtIds: [] });

    renderMatchPage();

    expect(screen.queryByText(t.match.emptyTitle)).not.toBeInTheDocument();
    expect(
      screen.getByTestId(`court-score-${firstMatch.courtId}`),
    ).toHaveTextContent('21 - 14');
  });

  it('evaluates WaitingQueueCard consecutive-rest danger threshold per round and flags excess streaks', () => {
    useSessionStore.getState().updateSetup({
      playerCount: 8,
      courtIds: ['C1'],
      targetRounds: 4,
    });

    // Advance to Round 3 (index 2), then lock it by advancing to Round 4 (index 3)
    useSessionStore.getState().nextRound();
    useSessionStore.getState().nextRound();
    useSessionStore.getState().nextRound();

    // Pause 2 players so current active count drops to 6 (limit 1), then inspect locked Round 3 (8 players, limit 2)
    useSessionStore.getState().togglePlayerActive('p1');
    useSessionStore.getState().togglePlayerActive('p2');
    useSessionStore.getState().setRound(2);

    const view = renderMatchPage();

    const queueSection = screen
      .getByRole('heading', { name: t.match.waitingQueueTitle })
      .closest('section');

    expect(queueSection).not.toBeNull();

    if (!queueSection) {
      return;
    }

    const twoRestBadges = within(queueSection).getAllByText(
      t.match.formatConsecutiveRests(2),
    );

    expect(twoRestBadges.length).toBeGreaterThanOrEqual(1);

    for (const badge of twoRestBadges) {
      expect(badge).not.toHaveClass('bg-danger');
    }

    view.unmount();

    // Verify 2 consecutive rests ARE flagged as danger when the round's limit is 1 (e.g., 5 players on 1 court)
    const players5 = useSessionStore.getState().players.slice(0, 5);
    useSessionStore.setState({
      players: players5.map((p) => ({ ...p, active: true })),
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

    const excessQueue = screen
      .getByRole('heading', { name: t.match.waitingQueueTitle })
      .closest('section');

    expect(excessQueue).not.toBeNull();

    if (!excessQueue) {
      return;
    }

    const excessBadge = within(excessQueue).getByText(
      t.match.formatConsecutiveRests(2),
    );

    expect(excessBadge).toHaveClass('bg-danger');
  });
});
