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
import { ErrorBoundary } from '@/shared/ui/ErrorBoundary';
import {
  createInitialSessionState,
  decodeSessionShare,
  encodeSessionShare,
  getTranslations,
  SHARE_PAYLOAD_VERSION,
  useSessionStore,
} from '@/state';

vi.mock('@/features/setup', () => ({
  SetupPage: () => <div data-testid="mock-setup-page">Setup Page</div>,
}));

vi.mock('@/features/match', () => ({
  MatchPage: () => <div data-testid="mock-match-page">Match Page</div>,
}));

vi.mock('@/features/players', () => ({
  PlayersPage: () => <div data-testid="mock-players-page">Players Page</div>,
}));

vi.mock('@/features/history', () => ({
  HistoryPage: () => <div data-testid="mock-history-page">History Page</div>,
}));

function LocationDisplay() {
  const location = useLocation();

  return (
    <div data-testid="location-display">
      {location.pathname}
      {location.search}
    </div>
  );
}

describe('AppShell & AppRoutes', () => {
  const tJa = getTranslations('ja');
  const tEn = getTranslations('en');

  beforeEach(() => {
    localStorage.clear();
    useSessionStore.setState({
      ...createInitialSessionState(),
    });
    document.documentElement.classList.remove('dark');
    document.documentElement.lang = 'ja';
  });

  afterEach(() => {
    cleanup();
    vi.useRealTimers();
    vi.restoreAllMocks();
  });

  it('highlights the matching bottom nav tab using route prefix matching and avoids h1 in header', () => {
    render(
      <MemoryRouter initialEntries={['/match/round-2']}>
        <Routes>
          <Route path="/" element={<AppShell />}>
            <Route path="match/*" element={<div>Match Subroute</div>} />
            <Route path="players/*" element={<div>Players Subroute</div>} />
            <Route path="history/*" element={<div>History Subroute</div>} />
            <Route path="settings/*" element={<div>Settings Subroute</div>} />
          </Route>
        </Routes>
      </MemoryRouter>,
    );

    const header = screen.getByRole('banner');

    expect(within(header).queryByRole('heading', { level: 1 })).toBeNull();
    expect(
      within(header).getByTestId('header-active-summary'),
    ).toHaveTextContent('8名・2面');

    const nav = screen.getByRole('navigation', { name: tJa.nav.ariaLabel });
    const matchLink = within(nav).getByRole('link', { name: tJa.nav.matches });
    const playersLink = within(nav).getByRole('link', {
      name: tJa.nav.players,
    });
    const historyLink = within(nav).getByRole('link', {
      name: tJa.nav.history,
    });
    const setupLink = within(nav).getByRole('link', { name: tJa.nav.setup });

    expect(matchLink).toHaveAttribute('aria-current', 'page');
    expect(matchLink.className).toContain('bg-primary');
    expect(matchLink.className).toContain('text-secondary');
    expect(playersLink).not.toHaveAttribute('aria-current');
    expect(historyLink).not.toHaveAttribute('aria-current');
    expect(setupLink).not.toHaveAttribute('aria-current');

    fireEvent.click(playersLink);

    expect(playersLink).toHaveAttribute('aria-current', 'page');
    expect(matchLink).not.toHaveAttribute('aria-current');

    fireEvent.click(historyLink);

    expect(historyLink).toHaveAttribute('aria-current', 'page');
    expect(playersLink).not.toHaveAttribute('aria-current');

    fireEvent.click(setupLink);

    expect(setupLink).toHaveAttribute('aria-current', 'page');
    expect(historyLink).not.toHaveAttribute('aria-current');
  });

  it('toggles dark class on documentElement and updates theme-color meta tag', () => {
    render(
      <MemoryRouter initialEntries={['/settings']}>
        <AppRoutes />
      </MemoryRouter>,
    );

    const themeButton = screen.getByRole('button', {
      name: tJa.header.toggleTheme,
    });

    expect(document.documentElement.classList.contains('dark')).toBe(false);
    expect(themeButton).toHaveAttribute('aria-pressed', 'false');
    expect(
      document
        .querySelector('meta[name="theme-color"]')
        ?.getAttribute('content'),
    ).toBe('#00113a');

    fireEvent.click(themeButton);

    expect(useSessionStore.getState().themeMode).toBe('dark');
    expect(document.documentElement.classList.contains('dark')).toBe(true);
    expect(themeButton).toHaveAttribute('aria-pressed', 'true');
    expect(
      document
        .querySelector('meta[name="theme-color"]')
        ?.getAttribute('content'),
    ).toBe('#081020');

    fireEvent.click(themeButton);

    expect(useSessionStore.getState().themeMode).toBe('light');
    expect(document.documentElement.classList.contains('dark')).toBe(false);
    expect(
      document
        .querySelector('meta[name="theme-color"]')
        ?.getAttribute('content'),
    ).toBe('#00113a');
  });

  it('switches locale between JP and EN and updates document lang, nav labels, and header summary', () => {
    render(
      <MemoryRouter initialEntries={['/settings']}>
        <AppRoutes />
      </MemoryRouter>,
    );

    expect(document.documentElement.lang).toBe('ja');
    expect(screen.getByTestId('header-active-summary')).toHaveTextContent(
      '8名・2面',
    );

    fireEvent.click(
      screen.getByRole('button', { name: tJa.header.toggleLocale }),
    );

    expect(useSessionStore.getState().locale).toBe('en');
    expect(document.documentElement.lang).toBe('en');
    expect(screen.getByTestId('header-active-summary')).toHaveTextContent(
      '8 players · 2 courts',
    );

    const nav = screen.getByRole('navigation', { name: tEn.nav.ariaLabel });

    expect(
      within(nav).getByRole('link', { name: tEn.nav.matches }),
    ).toBeVisible();
    expect(
      within(nav).getByRole('link', { name: tEn.nav.players }),
    ).toBeVisible();
    expect(
      within(nav).getByRole('link', { name: tEn.nav.history }),
    ).toBeVisible();
    expect(
      within(nav).getByRole('link', { name: tEn.nav.setup }),
    ).toBeVisible();
  });

  it('opens Share QR dialog with white quiet-zone wrapper and copies/handles clipboard failure', async () => {
    const writeTextMock = vi.fn().mockResolvedValue(undefined);
    Object.defineProperty(navigator, 'clipboard', {
      configurable: true,
      value: { writeText: writeTextMock },
    });

    render(
      <MemoryRouter initialEntries={['/match']}>
        <AppRoutes />
      </MemoryRouter>,
    );

    fireEvent.click(
      screen.getByRole('button', { name: tJa.header.shareSession }),
    );

    const dialog = screen.getByRole('dialog');

    expect(dialog).toBeVisible();

    const qrTitle = within(dialog).getByText(tJa.share.modalTitle, {
      selector: 'title',
    });
    const qrSvg = qrTitle.closest('svg');

    expect(qrSvg).not.toBeNull();
    expect(qrSvg?.parentElement?.className).toContain('bg-white');

    const urlInput = within(dialog).getByRole('textbox', {
      name: tJa.share.modalTitle,
    });

    expect(urlInput).toHaveAttribute('readonly');

    const shareUrlValue = (urlInput as HTMLInputElement).value;
    const parsedUrl = new URL(shareUrlValue);

    expect(parsedUrl.pathname).toBe('/match');

    const encodedToken = parsedUrl.searchParams.get('share') ?? '';
    const decodedSnapshot = decodeSessionShare(encodedToken);

    expect(decodedSnapshot).not.toBeNull();
    expect(decodedSnapshot?.players).toHaveLength(8);
    expect(decodedSnapshot?.rounds).toHaveLength(10);

    await act(async () => {
      fireEvent.click(
        within(dialog).getByRole('button', { name: tJa.share.copyUrlButton }),
      );
      await Promise.resolve();
    });

    expect(writeTextMock).toHaveBeenCalledWith(shareUrlValue);
    expect(within(dialog).getByRole('status')).toHaveTextContent(
      tJa.share.copiedToast,
    );

    writeTextMock.mockRejectedValueOnce(new Error('Clipboard blocked'));

    await act(async () => {
      fireEvent.click(
        within(dialog).getByRole('button', { name: tJa.share.copyUrlButton }),
      );
      await Promise.resolve();
    });

    expect(within(dialog).getByRole('status')).toHaveTextContent(
      tJa.share.copyFailedToast,
    );

    const closeButtons = within(dialog).getAllByRole('button', {
      name: tJa.share.closeButton,
    });

    expect(closeButtons.length).toBeGreaterThanOrEqual(1);

    fireEvent.click(closeButtons[0]!);

    expect(screen.queryByRole('dialog')).toBeNull();
  });

  it('renders QR SVG for 24 default players and degrades gracefully to qrTooLongNotice when share URL exceeds 2850 bytes', () => {
    useSessionStore.getState().updateSetup({
      playerCount: 24,
      courtIds: ['C1', 'C2', 'C3', 'C4', 'C5', 'C6'],
      targetRounds: 15,
    });

    const firstRender = render(
      <ErrorBoundary>
        <MemoryRouter initialEntries={['/match']}>
          <AppRoutes />
        </MemoryRouter>
      </ErrorBoundary>,
    );

    fireEvent.click(
      screen.getByRole('button', { name: tJa.header.shareSession }),
    );

    const defaultDialog = screen.getByRole('dialog');

    expect(
      within(defaultDialog).getByText(tJa.share.modalTitle, {
        selector: 'title',
      }),
    ).toBeInTheDocument();
    expect(
      within(defaultDialog).queryByText(tJa.share.qrTooLongNotice),
    ).toBeNull();
    expect(screen.queryByText(tJa.errorBoundary.title)).toBeNull();

    firstRender.unmount();

    const players = useSessionStore.getState().players;

    for (const player of players) {
      useSessionStore.getState().updatePlayer(player.id, {
        name: `選手_${String(player.number).padStart(2, '0')}_${'あいうえおかきくけこさしすせそたちつてと'.repeat(2)}`,
      });
    }

    render(
      <ErrorBoundary>
        <MemoryRouter initialEntries={['/match']}>
          <AppRoutes />
        </MemoryRouter>
      </ErrorBoundary>,
    );

    fireEvent.click(
      screen.getByRole('button', { name: tJa.header.shareSession }),
    );

    const overflowDialog = screen.getByRole('dialog');
    const overflowInput = within(overflowDialog).getByRole<HTMLInputElement>(
      'textbox',
      {
        name: tJa.share.modalTitle,
      },
    );

    expect(
      new TextEncoder().encode(overflowInput.value).length,
    ).toBeGreaterThan(2850);
    expect(
      within(overflowDialog).getByText(tJa.share.qrTooLongNotice),
    ).toBeVisible();
    expect(
      within(overflowDialog).queryByText(tJa.share.modalTitle, {
        selector: 'title',
      }),
    ).toBeNull();
    expect(screen.queryByText(tJa.errorBoundary.title)).toBeNull();
  });

  it('imports valid ?share= param on untouched session under StrictMode, strips query from URL, and handles invalid share tokens', () => {
    const encoded = encodeSessionShare({
      v: SHARE_PAYLOAD_VERSION,
      config: {
        mode: 'singles',
        courtIds: ['C3'],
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
    expect(screen.getByRole('status')).toHaveTextContent(
      tJa.share.importedBanner,
    );
    expect(useSessionStore.getState().previousSessionBackup).toBeNull();
    expect(
      screen.queryByRole('button', { name: tJa.share.undoImportCta }),
    ).toBeNull();
    expect(screen.getByTestId('location-display')).toHaveTextContent('/match');
    expect(screen.getByTestId('location-display').textContent).not.toContain(
      'share=',
    );
    expect(useSessionStore.getState().config.mode).toBe('singles');
    expect(useSessionStore.getState().players.map((p) => p.name)).toEqual([
      'Tanaka',
      'Sato',
    ]);

    firstRender.unmount();

    render(
      <StrictMode>
        <MemoryRouter initialEntries={['/match?share=not-a-valid-share-token']}>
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
      tJa.share.invalidShareBanner,
    );
    expect(screen.getByTestId('location-display')).toHaveTextContent('/match');

    fireEvent.click(screen.getByRole('button', { name: tJa.share.dismiss }));

    expect(screen.queryByRole('alert')).toBeNull();
  });

  it('prompts before overwriting an active session via ?share= under StrictMode, preserves on cancel, and supports undo after confirm', () => {
    const firstMatchId =
      useSessionStore.getState().rounds[0]?.matches[0]?.matchId ?? '';
    useSessionStore.getState().recordMatchScore(0, firstMatchId, 21, 15);

    const encoded = encodeSessionShare({
      v: SHARE_PAYLOAD_VERSION,
      config: {
        mode: 'singles',
        courtIds: ['C3'],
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

    const confirmDialog = screen.getByRole('dialog');

    expect(
      within(confirmDialog).getByText(tJa.share.confirmImportTitle),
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
        name: tJa.share.cancelImportCta,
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
        <MemoryRouter initialEntries={[`/match?share=${encoded}`]}>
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
        name: tJa.share.confirmImportCta,
      }),
    );

    expect(screen.queryByRole('dialog')).toBeNull();
    expect(useSessionStore.getState().config.mode).toBe('singles');
    expect(useSessionStore.getState().players.map((p) => p.name)).toEqual([
      'Tanaka',
      'Sato',
    ]);

    const importedBanner = screen.getByRole('status');

    expect(importedBanner).toHaveTextContent(tJa.share.importedBanner);

    fireEvent.click(
      within(importedBanner).getByRole('button', {
        name: tJa.share.undoImportCta,
      }),
    );

    expect(screen.getByRole('status')).toHaveTextContent(
      tJa.share.restoredBanner,
    );
    expect(
      screen.queryByRole('button', { name: tJa.share.undoImportCta }),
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
      v: SHARE_PAYLOAD_VERSION,
      config: {
        mode: 'singles',
        courtIds: ['C3'],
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
          <MemoryRouter initialEntries={[`/match?share=${encoded}`]}>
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
        name: tJa.share.confirmImportCta,
      });

      // Dispatch both clicks in a single act() so the second click fires before
      // React Router commits the transition closing the dialog.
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
          name: tJa.share.undoImportCta,
        }),
      );

      expect(screen.getByRole('status')).toHaveTextContent(
        tJa.share.restoredBanner,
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
      v: SHARE_PAYLOAD_VERSION,
      config: {
        mode: 'singles',
        courtIds: ['C3'],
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
        <MemoryRouter initialEntries={[`/match?share=${encoded}`]}>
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
        name: tJa.share.confirmImportCta,
      }),
    );

    expect(useSessionStore.getState().previousSessionBackup).not.toBeNull();
    expect(
      screen.getByRole('button', { name: tJa.share.undoImportCta }),
    ).toBeVisible();

    fireEvent.click(screen.getByRole('button', { name: tJa.share.dismiss }));

    expect(screen.queryByRole('status')).toBeNull();
    expect(
      screen.queryByRole('button', { name: tJa.share.undoImportCta }),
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
        <MemoryRouter initialEntries={[`/match?share=${encoded}`]}>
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
        name: tJa.share.confirmImportCta,
      }),
    );

    expect(useSessionStore.getState().previousSessionBackup).not.toBeNull();
    expect(
      screen.getByRole('button', { name: tJa.share.undoImportCta }),
    ).toBeVisible();

    const importedMatchId =
      useSessionStore.getState().rounds[0]?.matches[0]?.matchId ?? '';

    act(() => {
      useSessionStore.getState().recordMatchScore(0, importedMatchId, 11, 9);
    });

    expect(useSessionStore.getState().previousSessionBackup).toBeNull();
    expect(screen.getByRole('status')).toHaveTextContent(
      tJa.share.importedBanner,
    );
    expect(
      screen.queryByRole('button', { name: tJa.share.undoImportCta }),
    ).toBeNull();
  });

  it('redirects /?share= cleanly to /settings under StrictMode while preserving imported banner and confirm dialog state', () => {
    const encoded = encodeSessionShare({
      v: SHARE_PAYLOAD_VERSION,
      config: {
        mode: 'singles',
        courtIds: ['C3'],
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
        <MemoryRouter initialEntries={[`/?share=${encoded}`]}>
          <AppRoutes />
          <LocationDisplay />
        </MemoryRouter>
      </StrictMode>,
    );

    expect(screen.getByTestId('location-display')).toHaveTextContent(
      '/settings',
    );
    expect(screen.getByTestId('location-display').textContent).not.toContain(
      'share=',
    );
    expect(screen.getByTestId('mock-setup-page')).toBeVisible();
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(screen.getByRole('status')).toHaveTextContent(
      tJa.share.importedBanner,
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
        <MemoryRouter initialEntries={[`/?share=${encoded}`]}>
          <AppRoutes />
          <LocationDisplay />
        </MemoryRouter>
      </StrictMode>,
    );

    expect(screen.getByTestId('location-display')).toHaveTextContent(
      '/settings',
    );
    expect(screen.getByTestId('location-display').textContent).not.toContain(
      'share=',
    );
    expect(screen.getByTestId('mock-setup-page')).toBeVisible();

    const confirmDialog = screen.getByRole('dialog');

    expect(
      within(confirmDialog).getByText(tJa.share.confirmImportTitle),
    ).toBeVisible();
    expect(useSessionStore.getState().config.mode).toBe('doubles');
  });

  it('runs a single global timer interval, manages wakeLock, and triggers vibration when reaching zero', async () => {
    vi.useFakeTimers();
    const vibrateMock = vi.fn().mockReturnValue(true);
    Object.defineProperty(navigator, 'vibrate', {
      configurable: true,
      value: vibrateMock,
    });

    const releaseMock = vi.fn().mockResolvedValue(undefined);
    const requestWakeLockMock = vi.fn().mockResolvedValue({
      released: false,
      type: 'screen',
      release: releaseMock,
      onrelease: null,
      addEventListener: vi.fn(),
      removeEventListener: vi.fn(),
      dispatchEvent: vi.fn(),
    });
    Object.defineProperty(navigator, 'wakeLock', {
      configurable: true,
      value: { request: requestWakeLockMock },
    });

    render(
      <MemoryRouter initialEntries={['/match']}>
        <AppRoutes />
      </MemoryRouter>,
    );

    await act(async () => {
      useSessionStore.setState({
        timerRemainingSeconds: 2,
        timerRunning: true,
      });
      await Promise.resolve();
    });

    expect(requestWakeLockMock).toHaveBeenCalledWith('screen');

    act(() => {
      vi.advanceTimersByTime(1000);
    });

    expect(useSessionStore.getState().timerRemainingSeconds).toBe(1);
    expect(useSessionStore.getState().timerRunning).toBe(true);
    expect(vibrateMock).not.toHaveBeenCalled();

    await act(async () => {
      vi.advanceTimersByTime(1000);
      await Promise.resolve();
    });

    expect(useSessionStore.getState().timerRemainingSeconds).toBe(0);
    expect(useSessionStore.getState().timerRunning).toBe(false);
    expect(vibrateMock).toHaveBeenCalledWith([180, 90, 180]);
    expect(releaseMock).toHaveBeenCalledTimes(1);
  });

  it('reacquires WakeLock on visibilitychange after sentinel release and reconciles wall-clock timer', async () => {
    vi.useFakeTimers();
    const originalVisibilityDescriptor = Object.getOwnPropertyDescriptor(
      document,
      'visibilityState',
    );
    let visibilityStateValue: DocumentVisibilityState = 'visible';
    Object.defineProperty(document, 'visibilityState', {
      configurable: true,
      get: () => visibilityStateValue,
    });

    const vibrateMock = vi.fn().mockReturnValue(true);
    Object.defineProperty(navigator, 'vibrate', {
      configurable: true,
      value: vibrateMock,
    });

    const releaseListeners = new Set<() => void>();
    const firstSentinel = {
      released: false,
      type: 'screen' as const,
      release: vi.fn().mockResolvedValue(undefined),
      onrelease: null,
      addEventListener: vi.fn((type: string, listener: () => void) => {
        if (type === 'release') {
          releaseListeners.add(listener);
        }
      }),
      removeEventListener: vi.fn((type: string, listener: () => void) => {
        if (type === 'release') {
          releaseListeners.delete(listener);
        }
      }),
      dispatchEvent: vi.fn(),
    };
    const secondSentinel = {
      released: false,
      type: 'screen' as const,
      release: vi.fn().mockResolvedValue(undefined),
      onrelease: null,
      addEventListener: vi.fn(),
      removeEventListener: vi.fn(),
      dispatchEvent: vi.fn(),
    };
    const requestWakeLockMock = vi
      .fn()
      .mockResolvedValueOnce(firstSentinel)
      .mockResolvedValueOnce(secondSentinel);
    Object.defineProperty(navigator, 'wakeLock', {
      configurable: true,
      value: { request: requestWakeLockMock },
    });

    const syncSpy = vi.spyOn(useSessionStore.getState(), 'syncTimerToStorage');

    try {
      render(
        <MemoryRouter initialEntries={['/match']}>
          <AppRoutes />
        </MemoryRouter>,
      );

      await act(async () => {
        useSessionStore.setState({ timerRemainingSeconds: 5 });
        useSessionStore.getState().startTimer();
        await Promise.resolve();
      });

      expect(requestWakeLockMock).toHaveBeenCalledTimes(1);

      visibilityStateValue = 'hidden';
      act(() => {
        document.dispatchEvent(new Event('visibilitychange'));
      });

      expect(syncSpy).toHaveBeenCalledTimes(1);

      // Simulate browser/OS releasing WakeLock while hidden
      firstSentinel.released = true;

      for (const listener of releaseListeners) {
        listener();
      }

      // Advance wall clock without interval ticks, then return to visible
      vi.setSystemTime(Date.now() + 2000);
      visibilityStateValue = 'visible';

      await act(async () => {
        document.dispatchEvent(new Event('visibilitychange'));
        await Promise.resolve();
      });

      expect(useSessionStore.getState().timerRemainingSeconds).toBe(3);
      expect(useSessionStore.getState().timerRunning).toBe(true);
      expect(requestWakeLockMock).toHaveBeenCalledTimes(2);

      // Advance wall clock past remaining 3s and fire visibilitychange -> visible
      vi.setSystemTime(Date.now() + 4000);

      await act(async () => {
        document.dispatchEvent(new Event('visibilitychange'));
        await Promise.resolve();
      });

      expect(useSessionStore.getState().timerRemainingSeconds).toBe(0);
      expect(useSessionStore.getState().timerRunning).toBe(false);
      expect(vibrateMock).toHaveBeenCalledWith([180, 90, 180]);
    } finally {
      if (originalVisibilityDescriptor) {
        Object.defineProperty(
          document,
          'visibilityState',
          originalVisibilityDescriptor,
        );
      } else {
        Reflect.deleteProperty(document, 'visibilityState');
      }
    }
  });

  it('redirects unknown (*) routes and root index (/) to /settings', () => {
    const unknownRender = render(
      <MemoryRouter initialEntries={['/non-existent-route']}>
        <AppRoutes />
      </MemoryRouter>,
    );

    expect(screen.getByTestId('mock-setup-page')).toBeVisible();

    const navUnknown = screen.getByRole('navigation', {
      name: tJa.nav.ariaLabel,
    });

    expect(
      within(navUnknown).getByRole('link', { name: tJa.nav.setup }),
    ).toHaveAttribute('aria-current', 'page');

    unknownRender.unmount();

    render(
      <MemoryRouter initialEntries={['/']}>
        <AppRoutes />
      </MemoryRouter>,
    );

    expect(screen.getByTestId('mock-setup-page')).toBeVisible();
  });

  it('renders ErrorBoundary fallback and resets session on recovery action', () => {
    const consoleErrorSpy = vi
      .spyOn(console, 'error')
      .mockImplementation(() => undefined);

    let shouldThrow = true;

    function Bomb() {
      if (shouldThrow) {
        throw new Error('Boom render error');
      }

      return <div data-testid="recovered-child">Recovered</div>;
    }

    useSessionStore.getState().updateSetup({ playerCount: 12 });

    render(
      <ErrorBoundary>
        <Bomb />
      </ErrorBoundary>,
    );

    expect(screen.getByRole('alert')).toBeVisible();
    expect(screen.getByRole('alert').parentElement?.className).toContain(
      'min-h-dvh',
    );
    expect(screen.getByText(tJa.errorBoundary.title)).toBeVisible();
    expect(screen.getByText('Boom render error')).toBeVisible();

    shouldThrow = false;

    fireEvent.click(
      screen.getByRole('button', { name: tJa.errorBoundary.resetCta }),
    );

    expect(useSessionStore.getState().players).toHaveLength(8);
    expect(screen.getByTestId('recovered-child')).toBeVisible();
    expect(consoleErrorSpy).toHaveBeenCalled();
  });

  it('renders ErrorBoundary fallback safely when a non-Error value is thrown', () => {
    const consoleErrorSpy = vi
      .spyOn(console, 'error')
      .mockImplementation(() => undefined);

    function NonErrorBomb(): never {
      // eslint-disable-next-line @typescript-eslint/only-throw-error
      throw 'string failure';
    }

    render(
      <ErrorBoundary>
        <NonErrorBomb />
      </ErrorBoundary>,
    );

    expect(screen.getByRole('alert')).toBeVisible();
    expect(screen.getByText(tJa.errorBoundary.title)).toBeVisible();
    expect(screen.queryByText('string failure')).toBeNull();
    expect(consoleErrorSpy).toHaveBeenCalled();
  });

  it('keeps header and bottom nav usable when a route throws inside AppShell and recovers on navigation', () => {
    const consoleErrorSpy = vi
      .spyOn(console, 'error')
      .mockImplementation(() => undefined);

    function CrashingMatchRoute(): never {
      throw new Error('Route crashed');
    }

    render(
      <MemoryRouter initialEntries={['/match']}>
        <Routes>
          <Route path="/" element={<AppShell />}>
            <Route path="match" element={<CrashingMatchRoute />} />
            <Route
              path="players"
              element={<div data-testid="recovered-players">Players OK</div>}
            />
          </Route>
        </Routes>
      </MemoryRouter>,
    );

    expect(screen.getByRole('banner')).toBeVisible();

    const alert = screen.getByRole('alert');

    expect(alert).toBeVisible();
    expect(alert.parentElement?.className).toContain('py-4');
    expect(alert.parentElement?.className).not.toContain('min-h-dvh');
    expect(screen.getByText(tJa.errorBoundary.title)).toBeVisible();
    expect(screen.getByText('Route crashed')).toBeVisible();

    const nav = screen.getByRole('navigation', { name: tJa.nav.ariaLabel });

    expect(nav).toBeVisible();

    const playersLink = within(nav).getByRole('link', {
      name: tJa.nav.players,
    });

    fireEvent.click(playersLink);

    expect(screen.getByTestId('recovered-players')).toBeVisible();
    expect(screen.queryByRole('alert')).toBeNull();
    expect(playersLink).toHaveAttribute('aria-current', 'page');
    expect(consoleErrorSpy).toHaveBeenCalled();
  });
});
