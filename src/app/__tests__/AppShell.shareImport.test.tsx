import { StrictMode } from 'react';
import { MemoryRouter, Route, Routes, useLocation } from 'react-router';
import {
  act,
  cleanup,
  fireEvent,
  render,
  screen,
  within,
} from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { AppShell } from '@/app/AppShell';
import { AppRoutes } from '@/app/router';
import {
  COPY,
  createInitialSessionState,
  encodeSessionShare,
  SHARE_WIRE_VERSION,
  useSessionStore,
} from '@/state';
import {
  drainActivePropertyRestorers,
  encodeRawSharePayload,
} from './timerBrowserMocks';

vi.mock('@/features/setup', () => ({
  SetupPage: () => <div data-testid="mock-setup-page">Setup Page</div>,
}));

vi.mock('@/features/match', () => ({
  MatchPage: () => <div data-testid="mock-match-page">Match Page</div>,
}));

function LocationDisplay() {
  const location = useLocation();

  return (
    <div data-testid="location-display">
      {location.pathname}
      {location.search}
      {location.hash}
    </div>
  );
}

describe('AppShell #share= import, overwrite confirm & undo', () => {
  beforeEach(() => {
    localStorage.clear();
    useSessionStore.setState({
      ...createInitialSessionState(),
    });
  });

  afterEach(() => {
    try {
      cleanup();
    } finally {
      try {
        vi.useRealTimers();
        drainActivePropertyRestorers();
      } finally {
        vi.restoreAllMocks();
      }
    }
  });

  it('imports valid #share= fragment on untouched session under StrictMode, strips fragment from URL, preserves recipient timerEnabled, and handles invalid share tokens', () => {
    useSessionStore.getState().setTimerEnabled(true);

    const encoded = encodeSessionShare({
      config: {
        mode: 'singles',
        courtIds: ['C1'],
        targetRounds: 4,
        timerSeconds: 420,
        balanceTiers: false,
        seed: 7,
      },
      players: [
        { id: 'p1', number: 1, name: 'Tanaka', tier: 'A', active: true },
        { id: 'p2', number: 2, name: 'Sato', tier: 'B', active: true },
      ],
      currentRoundIndex: 0,
    });

    const firstRender = render(
      <StrictMode>
        <MemoryRouter initialEntries={[`/match#share=${encoded}`]}>
          <Routes>
            <Route path="/" element={<AppShell />}>
              <Route
                path="match"
                element={
                  <>
                    <div>Match Content</div>
                    <LocationDisplay />
                  </>
                }
              />
            </Route>
          </Routes>
        </MemoryRouter>
      </StrictMode>,
    );

    expect(screen.queryByRole('dialog')).toBeNull();
    expect(screen.getByRole('status')).toHaveTextContent(
      COPY.share.importedBanner,
    );
    expect(useSessionStore.getState().previousSessionBackup).toBeNull();
    expect(
      screen.queryByRole('button', { name: COPY.share.undoImportCta }),
    ).toBeNull();
    expect(screen.getByTestId('location-display')).toHaveTextContent('/match');
    expect(screen.getByTestId('location-display').textContent).not.toContain(
      'share=',
    );
    expect(useSessionStore.getState().config.mode).toBe('singles');
    expect(useSessionStore.getState().config.timerSeconds).toBe(420);
    expect(useSessionStore.getState().timerEnabled).toBe(true);
    expect(useSessionStore.getState().players.map((p) => p.name)).toEqual([
      'Tanaka',
      'Sato',
    ]);

    firstRender.unmount();

    render(
      <StrictMode>
        <MemoryRouter initialEntries={['/match#share=not-a-valid-share-token']}>
          <Routes>
            <Route path="/" element={<AppShell />}>
              <Route
                path="match"
                element={
                  <>
                    <div>Match Content</div>
                    <LocationDisplay />
                  </>
                }
              />
            </Route>
          </Routes>
        </MemoryRouter>
      </StrictMode>,
    );

    expect(screen.getByRole('alert')).toHaveTextContent(
      COPY.share.invalidShareBanner,
    );
    expect(screen.getByTestId('location-display')).toHaveTextContent('/match');

    fireEvent.click(screen.getByRole('button', { name: COPY.share.dismiss }));

    expect(screen.queryByRole('alert')).toBeNull();
  });

  it('ignores query-based ?share= parameters without importing or modifying state', () => {
    const encoded = encodeSessionShare({
      config: {
        mode: 'singles',
        courtIds: ['C1'],
        targetRounds: 4,
        timerSeconds: 420,
        balanceTiers: false,
        seed: 7,
      },
      players: [
        { id: 'p1', number: 1, name: 'Tanaka', tier: 'A', active: true },
        { id: 'p2', number: 2, name: 'Sato', tier: 'B', active: true },
      ],
      currentRoundIndex: 0,
    });

    render(
      <StrictMode>
        <MemoryRouter initialEntries={[`/match?share=${encoded}`]}>
          <Routes>
            <Route path="/" element={<AppShell />}>
              <Route
                path="match"
                element={
                  <>
                    <div>Match Content</div>
                    <LocationDisplay />
                  </>
                }
              />
            </Route>
          </Routes>
        </MemoryRouter>
      </StrictMode>,
    );

    expect(screen.queryByRole('dialog')).toBeNull();
    expect(screen.queryByRole('status')).toBeNull();
    expect(screen.queryByRole('alert')).toBeNull();
    expect(useSessionStore.getState().config.mode).toBe('doubles');
    expect(screen.getByTestId('location-display')).toHaveTextContent(
      `/match?share=${encoded}`,
    );
  });

  it('shows invalid-share banner and preserves existing store when #share= carries r: [] with 0 playable courts under StrictMode', () => {
    useSessionStore.getState().updateSetup({ mode: 'singles', playerCount: 4 });
    const prevMode = useSessionStore.getState().config.mode;
    const prevPlayers = useSessionStore.getState().players;
    const prevRounds = useSessionStore.getState().rounds;
    const rawEmptyZeroCourtToken = encodeRawSharePayload({
      w: SHARE_WIRE_VERSION,
      c: [0, [1], 5, 600, 0, 1],
      p: [1, 2, 3],
      i: 0,
      r: [],
    });

    render(
      <StrictMode>
        <MemoryRouter
          initialEntries={[`/match#share=${rawEmptyZeroCourtToken}`]}
        >
          <Routes>
            <Route path="/" element={<AppShell />}>
              <Route
                path="match"
                element={
                  <>
                    <div>Match Content</div>
                    <LocationDisplay />
                  </>
                }
              />
            </Route>
          </Routes>
        </MemoryRouter>
      </StrictMode>,
    );

    expect(screen.getByRole('alert')).toHaveTextContent(
      COPY.share.invalidShareBanner,
    );
    expect(screen.getByTestId('location-display')).toHaveTextContent('/match');
    expect(screen.getByTestId('location-display').textContent).not.toContain(
      'share=',
    );
    expect(useSessionStore.getState().config.mode).toBe(prevMode);
    expect(useSessionStore.getState().players).toEqual(prevPlayers);
    expect(useSessionStore.getState().rounds).toEqual(prevRounds);
  });

  it('prompts before overwriting an active session via #share= under StrictMode, preserves on cancel, and supports undo after confirm', () => {
    const firstMatchId =
      useSessionStore.getState().rounds[0]?.matches[0]?.matchId ?? '';
    useSessionStore.getState().recordMatchScore(0, firstMatchId, 21, 15);

    const encoded = encodeSessionShare({
      config: {
        mode: 'singles',
        courtIds: ['C1'],
        targetRounds: 4,
        timerSeconds: 420,
        balanceTiers: false,
        seed: 7,
      },
      players: [
        { id: 'p1', number: 1, name: 'Tanaka', tier: 'A', active: true },
        { id: 'p2', number: 2, name: 'Sato', tier: 'B', active: true },
      ],
      currentRoundIndex: 0,
    });

    const cancelRender = render(
      <StrictMode>
        <MemoryRouter initialEntries={[`/match#share=${encoded}`]}>
          <Routes>
            <Route path="/" element={<AppShell />}>
              <Route
                path="match"
                element={
                  <>
                    <div>Match Content</div>
                    <LocationDisplay />
                  </>
                }
              />
            </Route>
          </Routes>
        </MemoryRouter>
      </StrictMode>,
    );

    const confirmDialog = screen.getByRole('dialog');

    expect(
      within(confirmDialog).getByText(COPY.share.confirmImportTitle),
    ).toBeVisible();
    expect(screen.getByTestId('location-display')).toHaveTextContent('/match');
    expect(screen.getByTestId('location-display').textContent).not.toContain(
      'share=',
    );
    expect(useSessionStore.getState().config.mode).toBe('doubles');
    expect(
      useSessionStore.getState().rounds[0]?.matches[0]?.score,
    ).toMatchObject({
      teamAScore: 21,
      teamBScore: 15,
    });

    fireEvent.click(
      within(confirmDialog).getByRole('button', {
        name: COPY.share.cancelImportCta,
      }),
    );

    expect(screen.queryByRole('dialog')).toBeNull();
    expect(useSessionStore.getState().config.mode).toBe('doubles');
    expect(
      useSessionStore.getState().rounds[0]?.matches[0]?.score,
    ).toMatchObject({
      teamAScore: 21,
      teamBScore: 15,
    });

    cancelRender.unmount();

    render(
      <StrictMode>
        <MemoryRouter initialEntries={[`/match#share=${encoded}`]}>
          <Routes>
            <Route path="/" element={<AppShell />}>
              <Route path="match" element={<div>Match Content</div>} />
            </Route>
          </Routes>
        </MemoryRouter>
      </StrictMode>,
    );

    const secondDialog = screen.getByRole('dialog');

    fireEvent.click(
      within(secondDialog).getByRole('button', {
        name: COPY.share.confirmImportCta,
      }),
    );

    expect(screen.queryByRole('dialog')).toBeNull();
    expect(useSessionStore.getState().config.mode).toBe('singles');
    expect(useSessionStore.getState().players.map((p) => p.name)).toEqual([
      'Tanaka',
      'Sato',
    ]);

    const importedBanner = screen.getByRole('status');

    expect(importedBanner).toHaveTextContent(COPY.share.importedBanner);

    const undoButton = within(importedBanner).getByRole('button', {
      name: COPY.share.undoImportCta,
    });

    expect(undoButton).toHaveClass('bg-surface-card', 'text-primary');

    fireEvent.click(undoButton);

    expect(screen.getByRole('status')).toHaveTextContent(
      COPY.share.restoredBanner,
    );
    expect(
      screen.queryByRole('button', { name: COPY.share.undoImportCta }),
    ).toBeNull();
    expect(useSessionStore.getState().config.mode).toBe('doubles');
    expect(useSessionStore.getState().players).toHaveLength(8);
    expect(
      useSessionStore.getState().rounds[0]?.matches[0]?.score,
    ).toMatchObject({
      teamAScore: 21,
      teamBScore: 15,
    });
  });

  it('imports only once on rapid double-click of confirmImportCta and preserves backup for undo', () => {
    const firstMatchId =
      useSessionStore.getState().rounds[0]?.matches[0]?.matchId ?? '';
    useSessionStore.getState().recordMatchScore(0, firstMatchId, 21, 15);

    const encoded = encodeSessionShare({
      config: {
        mode: 'singles',
        courtIds: ['C1'],
        targetRounds: 4,
        timerSeconds: 420,
        balanceTiers: false,
        seed: 7,
      },
      players: [
        { id: 'p1', number: 1, name: 'Tanaka', tier: 'A', active: true },
        { id: 'p2', number: 2, name: 'Sato', tier: 'B', active: true },
      ],
      currentRoundIndex: 0,
    });

    const originalImport = useSessionStore.getState().importSharedSession;
    const importSpy = vi.fn(originalImport);
    useSessionStore.setState({ importSharedSession: importSpy });

    try {
      render(
        <StrictMode>
          <MemoryRouter initialEntries={[`/match#share=${encoded}`]}>
            <Routes>
              <Route path="/" element={<AppShell />}>
                <Route path="match" element={<div>Match Content</div>} />
              </Route>
            </Routes>
          </MemoryRouter>
        </StrictMode>,
      );

      const confirmDialog = screen.getByRole('dialog');
      const confirmButton = within(confirmDialog).getByRole('button', {
        name: COPY.share.confirmImportCta,
      });

      act(() => {
        confirmButton.click();
        confirmButton.click();
      });

      expect(importSpy).toHaveBeenCalledTimes(1);
      expect(screen.queryByRole('dialog')).toBeNull();
      expect(useSessionStore.getState().config.mode).toBe('singles');
      expect(
        useSessionStore.getState().previousSessionBackup?.config.mode,
      ).toBe('doubles');

      const importedBanner = screen.getByRole('status');

      fireEvent.click(
        within(importedBanner).getByRole('button', {
          name: COPY.share.undoImportCta,
        }),
      );

      expect(screen.getByRole('status')).toHaveTextContent(
        COPY.share.restoredBanner,
      );
      expect(useSessionStore.getState().config.mode).toBe('doubles');
      expect(useSessionStore.getState().players).toHaveLength(8);
      expect(
        useSessionStore.getState().rounds[0]?.matches[0]?.score,
      ).toMatchObject({
        teamAScore: 21,
        teamBScore: 15,
      });
    } finally {
      useSessionStore.setState({ importSharedSession: originalImport });
    }
  });

  it('clears previousSessionBackup when dismissing the imported banner or recording a score post-import', () => {
    const encoded = encodeSessionShare({
      config: {
        mode: 'singles',
        courtIds: ['C1'],
        targetRounds: 4,
        timerSeconds: 420,
        balanceTiers: false,
        seed: 7,
      },
      players: [
        { id: 'p1', number: 1, name: 'Tanaka', tier: 'A', active: true },
        { id: 'p2', number: 2, name: 'Sato', tier: 'B', active: true },
      ],
      currentRoundIndex: 0,
    });

    const firstMatchId =
      useSessionStore.getState().rounds[0]?.matches[0]?.matchId ?? '';
    useSessionStore.getState().recordMatchScore(0, firstMatchId, 21, 15);

    const dismissRender = render(
      <StrictMode>
        <MemoryRouter initialEntries={[`/match#share=${encoded}`]}>
          <Routes>
            <Route path="/" element={<AppShell />}>
              <Route path="match" element={<div>Match Content</div>} />
            </Route>
          </Routes>
        </MemoryRouter>
      </StrictMode>,
    );

    fireEvent.click(
      within(screen.getByRole('dialog')).getByRole('button', {
        name: COPY.share.confirmImportCta,
      }),
    );

    expect(useSessionStore.getState().previousSessionBackup).not.toBeNull();
    expect(
      screen.getByRole('button', { name: COPY.share.undoImportCta }),
    ).toBeVisible();

    fireEvent.click(screen.getByRole('button', { name: COPY.share.dismiss }));

    expect(screen.queryByRole('status')).toBeNull();
    expect(
      screen.queryByRole('button', { name: COPY.share.undoImportCta }),
    ).toBeNull();
    expect(useSessionStore.getState().previousSessionBackup).toBeNull();

    dismissRender.unmount();

    useSessionStore.setState({
      ...createInitialSessionState(),
    });
    const nextMatchId =
      useSessionStore.getState().rounds[0]?.matches[0]?.matchId ?? '';
    useSessionStore.getState().recordMatchScore(0, nextMatchId, 21, 15);

    render(
      <StrictMode>
        <MemoryRouter initialEntries={[`/match#share=${encoded}`]}>
          <Routes>
            <Route path="/" element={<AppShell />}>
              <Route path="match" element={<div>Match Content</div>} />
            </Route>
          </Routes>
        </MemoryRouter>
      </StrictMode>,
    );

    fireEvent.click(
      within(screen.getByRole('dialog')).getByRole('button', {
        name: COPY.share.confirmImportCta,
      }),
    );

    expect(useSessionStore.getState().previousSessionBackup).not.toBeNull();
    expect(
      screen.getByRole('button', { name: COPY.share.undoImportCta }),
    ).toBeVisible();

    const importedMatchId =
      useSessionStore.getState().rounds[0]?.matches[0]?.matchId ?? '';

    act(() => {
      useSessionStore.getState().recordMatchScore(0, importedMatchId, 11, 9);
    });

    expect(useSessionStore.getState().previousSessionBackup).toBeNull();
    expect(screen.getByRole('status')).toHaveTextContent(
      COPY.share.importedBanner,
    );
    expect(
      screen.queryByRole('button', { name: COPY.share.undoImportCta }),
    ).toBeNull();
  });

  it('redirects unknown routes with #share= cleanly to /match under StrictMode while preserving banner and confirm dialog state', () => {
    const encoded = encodeSessionShare({
      config: {
        mode: 'singles',
        courtIds: ['C1'],
        targetRounds: 4,
        timerSeconds: 420,
        balanceTiers: false,
        seed: 7,
      },
      players: [
        { id: 'p1', number: 1, name: 'Tanaka', tier: 'A', active: true },
        { id: 'p2', number: 2, name: 'Sato', tier: 'B', active: true },
      ],
      currentRoundIndex: 0,
    });

    const untouchedRender = render(
      <StrictMode>
        <MemoryRouter initialEntries={[`/unknown#share=${encoded}`]}>
          <AppRoutes />
          <LocationDisplay />
        </MemoryRouter>
      </StrictMode>,
    );

    expect(screen.getByTestId('location-display')).toHaveTextContent('/match');
    expect(screen.getByTestId('location-display').textContent).not.toContain(
      'share=',
    );
    expect(screen.getByTestId('mock-match-page')).toBeVisible();
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(screen.getByRole('status')).toHaveTextContent(
      COPY.share.importedBanner,
    );
    expect(useSessionStore.getState().config.mode).toBe('singles');
    expect(useSessionStore.getState().players.map((p) => p.name)).toEqual([
      'Tanaka',
      'Sato',
    ]);

    untouchedRender.unmount();

    useSessionStore.setState({
      ...createInitialSessionState(),
    });
    const firstMatchId =
      useSessionStore.getState().rounds[0]?.matches[0]?.matchId ?? '';
    useSessionStore.getState().recordMatchScore(0, firstMatchId, 21, 15);

    render(
      <StrictMode>
        <MemoryRouter initialEntries={[`/unknown-path#share=${encoded}`]}>
          <AppRoutes />
          <LocationDisplay />
        </MemoryRouter>
      </StrictMode>,
    );

    expect(screen.getByTestId('location-display')).toHaveTextContent('/match');
    expect(screen.getByTestId('location-display').textContent).not.toContain(
      'share=',
    );
    expect(screen.getByTestId('mock-match-page')).toBeVisible();

    const confirmDialog = screen.getByRole('dialog');

    expect(
      within(confirmDialog).getByText(COPY.share.confirmImportTitle),
    ).toBeVisible();
    expect(useSessionStore.getState().config.mode).toBe('doubles');
  });

  it('keeps default timerEnabled false while applying shared timerSeconds, ignores unknown routes with ?share=, and preserves unrelated search/hash across share actions', () => {
    const encoded = encodeSessionShare({
      config: {
        mode: 'singles',
        courtIds: ['C1'],
        targetRounds: 4,
        timerSeconds: 420,
        balanceTiers: false,
        seed: 7,
      },
      players: [
        { id: 'p1', number: 1, name: 'Tanaka', tier: 'A', active: true },
        { id: 'p2', number: 2, name: 'Sato', tier: 'B', active: true },
      ],
      currentRoundIndex: 0,
    });

    const unknownQueryRender = render(
      <StrictMode>
        <MemoryRouter initialEntries={[`/unknown?share=${encoded}`]}>
          <AppRoutes />
          <LocationDisplay />
        </MemoryRouter>
      </StrictMode>,
    );

    expect(screen.getByTestId('mock-setup-page')).toBeVisible();
    expect(screen.getByTestId('location-display')).toHaveTextContent(
      `/?share=${encoded}`,
    );
    expect(screen.queryByRole('status')).toBeNull();
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(useSessionStore.getState().config.mode).toBe('doubles');

    unknownQueryRender.unmount();

    // Default timerEnabled (false) stays false while config.timerSeconds & remaining update
    const untouchedRender = render(
      <StrictMode>
        <MemoryRouter initialEntries={[`/match?foo=1#bar=2&share=${encoded}`]}>
          <Routes>
            <Route path="/" element={<AppShell />}>
              <Route
                path="match"
                element={
                  <>
                    <div>Match Content</div>
                    <LocationDisplay />
                  </>
                }
              />
            </Route>
          </Routes>
        </MemoryRouter>
      </StrictMode>,
    );

    expect(useSessionStore.getState().timerEnabled).toBe(false);
    expect(useSessionStore.getState().config.timerSeconds).toBe(420);
    expect(useSessionStore.getState().timerRemainingSeconds).toBe(420);
    expect(screen.getByTestId('location-display')).toHaveTextContent(
      '/match?foo=1#bar=2',
    );

    untouchedRender.unmount();

    // Preserve unrelated search and hash across confirm, undo, and dismiss
    useSessionStore.setState({
      ...createInitialSessionState(),
    });
    const firstMatchId =
      useSessionStore.getState().rounds[0]?.matches[0]?.matchId ?? '';
    useSessionStore.getState().recordMatchScore(0, firstMatchId, 21, 15);

    render(
      <StrictMode>
        <MemoryRouter initialEntries={[`/match?foo=1#bar=2&share=${encoded}`]}>
          <Routes>
            <Route path="/" element={<AppShell />}>
              <Route
                path="match"
                element={
                  <>
                    <div>Match Content</div>
                    <LocationDisplay />
                  </>
                }
              />
            </Route>
          </Routes>
        </MemoryRouter>
      </StrictMode>,
    );

    expect(screen.getByTestId('location-display')).toHaveTextContent(
      '/match?foo=1#bar=2',
    );

    fireEvent.click(
      within(screen.getByRole('dialog')).getByRole('button', {
        name: COPY.share.confirmImportCta,
      }),
    );

    expect(screen.getByTestId('location-display')).toHaveTextContent(
      '/match?foo=1#bar=2',
    );

    fireEvent.click(
      screen.getByRole('button', { name: COPY.share.undoImportCta }),
    );

    expect(screen.getByTestId('location-display')).toHaveTextContent(
      '/match?foo=1#bar=2',
    );

    fireEvent.click(screen.getByRole('button', { name: COPY.share.dismiss }));

    expect(screen.getByTestId('location-display')).toHaveTextContent(
      '/match?foo=1#bar=2',
    );
  });
});
