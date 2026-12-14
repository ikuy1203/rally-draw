import { StrictMode, useState } from 'react';
import { Link, MemoryRouter, Route, Routes, useLocation } from 'react-router';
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
import type { CourtMatch, Player } from '@/domain';
import {
  BottomSheet,
  ErrorBoundary,
  ScoreEntryModal,
  ShareSessionDialog,
} from '@/shared/ui';
import {
  COPY,
  createInitialSessionState,
  decodeSessionShare,
  encodeSessionShare,
  SESSION_STORAGE_KEY,
  useSessionStore,
} from '@/state';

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
    </div>
  );
}

describe('AppShell, AppRoutes & Shared UI', () => {
  beforeEach(() => {
    localStorage.clear();
    useSessionStore.setState({
      ...createInitialSessionState(),
    });
  });

  afterEach(() => {
    cleanup();
    vi.useRealTimers();
    vi.restoreAllMocks();
  });

  it('renders 2-screen layout without bottom nav or theme/locale toggles', () => {
    render(
      <MemoryRouter initialEntries={['/']}>
        <AppRoutes />
      </MemoryRouter>,
    );

    expect(screen.getByTestId('mock-setup-page')).toBeVisible();
    expect(screen.getByRole('main')).toContainElement(
      screen.getByTestId('mock-setup-page'),
    );
    expect(screen.queryByRole('navigation')).toBeNull();
    expect(
      screen.queryByRole('button', { name: /ダークモード|ライトモード/ }),
    ).toBeNull();
    expect(screen.queryByRole('button', { name: /言語|JP|EN/ })).toBeNull();
  });

  it('routes / to SetupPage, /match to MatchPage, and unknown routes to /', () => {
    const cases: readonly (readonly [string, string, string])[] = [
      ['/', '/', 'mock-setup-page'],
      ['/match', '/match', 'mock-match-page'],
      ['/non-existent-route', '/', 'mock-setup-page'],
    ];

    for (const [initialEntry, expectedPath, expectedTestId] of cases) {
      const view = render(
        <MemoryRouter initialEntries={[initialEntry]}>
          <AppRoutes />
          <LocationDisplay />
        </MemoryRouter>,
      );

      expect(screen.getByTestId(expectedTestId)).toBeVisible();
      expect(screen.getByTestId('location-display')).toHaveTextContent(
        expectedPath,
      );
      view.unmount();
    }
  });

  it('renders ShareSessionDialog with #0f5132 QR code inside white quiet-zone wrapper and handles copy/clipboard failure', async () => {
    const writeTextMock = vi.fn().mockResolvedValue(undefined);
    Object.defineProperty(navigator, 'clipboard', {
      configurable: true,
      value: { writeText: writeTextMock },
    });

    function ShareHarness() {
      const [open, setOpen] = useState(true);

      return <ShareSessionDialog open={open} onOpenChange={setOpen} />;
    }

    render(<ShareHarness />);

    const dialog = screen.getByRole('dialog');

    expect(dialog).toBeVisible();

    const qrTitle = within(dialog).getByText(COPY.share.modalTitle, {
      selector: 'title',
    });
    const qrSvg = qrTitle.closest('svg');

    expect(qrSvg).not.toBeNull();
    expect(qrSvg?.parentElement?.className).toContain('bg-white');
    expect(qrSvg?.innerHTML).toContain('#0f5132');

    const urlInput = within(dialog).getByRole('textbox', {
      name: COPY.share.modalTitle,
    });

    expect(urlInput).toHaveAttribute('readonly');
    expect(urlInput).toHaveClass('min-h-[44px]', 'text-base', 'sm:text-xs');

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
        within(dialog).getByRole('button', { name: COPY.share.copyUrlButton }),
      );
      await Promise.resolve();
    });

    expect(writeTextMock).toHaveBeenCalledWith(shareUrlValue);
    expect(within(dialog).getByRole('status')).toHaveTextContent(
      COPY.share.copiedToast,
    );

    writeTextMock.mockRejectedValueOnce(new Error('Clipboard blocked'));

    await act(async () => {
      fireEvent.click(
        within(dialog).getByRole('button', { name: COPY.share.copyUrlButton }),
      );
      await Promise.resolve();
    });

    expect(within(dialog).getByRole('status')).toHaveTextContent(
      COPY.share.copyFailedToast,
    );

    const closeButtons = within(dialog).getAllByRole('button', {
      name: COPY.share.closeButton,
    });

    expect(closeButtons.length).toBeGreaterThanOrEqual(1);

    fireEvent.click(closeButtons[0]!);

    expect(screen.queryByRole('dialog')).toBeNull();
  });

  it('renders QR SVG for 24 default players and degrades gracefully to qrTooLongNotice when share URL exceeds 2850 bytes', () => {
    useSessionStore.getState().updateSetup({
      playerCount: 24,
      courtCount: 6,
      targetRounds: 15,
    });

    const firstRender = render(
      <ErrorBoundary>
        <ShareSessionDialog open={true} onOpenChange={() => undefined} />
      </ErrorBoundary>,
    );

    const defaultDialog = screen.getByRole('dialog');

    expect(
      within(defaultDialog).getByText(COPY.share.modalTitle, {
        selector: 'title',
      }),
    ).toBeInTheDocument();
    expect(
      within(defaultDialog).queryByText(COPY.share.qrTooLongNotice),
    ).toBeNull();
    expect(screen.queryByText(COPY.errorBoundary.title)).toBeNull();

    firstRender.unmount();

    const players = useSessionStore.getState().players;

    for (const player of players) {
      useSessionStore.getState().updatePlayer(player.id, {
        name: `選手_${String(player.number).padStart(2, '0')}_${'あいうえおかきくけこさしすせそたちつてと'.repeat(2)}`,
      });
    }

    render(
      <ErrorBoundary>
        <ShareSessionDialog open={true} onOpenChange={() => undefined} />
      </ErrorBoundary>,
    );

    const overflowDialog = screen.getByRole('dialog');
    const overflowInput = within(overflowDialog).getByRole<HTMLInputElement>(
      'textbox',
      {
        name: COPY.share.modalTitle,
      },
    );

    expect(
      new TextEncoder().encode(overflowInput.value).length,
    ).toBeGreaterThan(2850);
    expect(
      within(overflowDialog).getByText(COPY.share.qrTooLongNotice),
    ).toBeVisible();
    expect(
      within(overflowDialog).queryByText(COPY.share.modalTitle, {
        selector: 'title',
      }),
    ).toBeNull();
    expect(screen.queryByText(COPY.errorBoundary.title)).toBeNull();
  });

  it('renders BottomSheet (with visible and sr-only headers) and unified ScoreEntryModal', () => {
    const onOpenChange = vi.fn();
    const sheetView = render(
      <BottomSheet
        open={true}
        onOpenChange={onOpenChange}
        title="メンバー調整"
        headerRight={<span>参加中 8名</span>}
      >
        <div>Sheet Body</div>
      </BottomSheet>,
    );

    const sheetDialog = screen.getByRole('dialog', { name: 'メンバー調整' });

    expect(sheetDialog).toBeVisible();
    expect(within(sheetDialog).getByText('参加中 8名')).toBeVisible();
    expect(within(sheetDialog).getByText('Sheet Body')).toBeVisible();
    fireEvent.click(
      within(sheetDialog).getByRole('button', { name: '閉じる' }),
    );
    expect(onOpenChange).toHaveBeenCalledWith(false);

    sheetView.rerender(
      <BottomSheet
        open={true}
        onOpenChange={onOpenChange}
        title="公平性チェック"
        hideHeader={true}
      >
        <div>Hidden Header Body</div>
      </BottomSheet>,
    );

    expect(
      screen.getByRole('dialog', { name: '公平性チェック' }),
    ).toBeVisible();
    sheetView.unmount();

    const playerById = new Map<string, Player>([
      ['p1', { id: 'p1', number: 1, name: '佐藤', tier: 'A', active: true }],
      ['p2', { id: 'p2', number: 2, name: '鈴木', tier: 'B', active: true }],
      ['p3', { id: 'p3', number: 3, name: '高橋', tier: 'B', active: true }],
      ['p4', { id: 'p4', number: 4, name: '田中', tier: 'C', active: true }],
    ]);
    const match: CourtMatch = {
      matchId: 'r0-C1',
      courtId: 'C1',
      teamA: { playerIds: ['p1', 'p2'] },
      teamB: { playerIds: ['p3', 'p4'] },
      score: { teamAScore: 19, teamBScore: 17, updatedAt: 1 },
    };
    const onSave = vi.fn();
    const onClear = vi.fn();
    const onClose = vi.fn();

    render(
      <ScoreEntryModal
        open={true}
        match={match}
        roundIndex={0}
        playerById={playerById}
        onSave={onSave}
        onClear={onClear}
        onClose={onClose}
      />,
    );

    const scoreDialog = screen.getByRole('dialog');

    expect(within(scoreDialog).getByText('第1コート スコア入力')).toBeVisible();
    expect(
      within(scoreDialog).getByRole('spinbutton', { name: '上段' }),
    ).toHaveValue(19);
    expect(
      within(scoreDialog).getByRole('spinbutton', { name: '下段' }),
    ).toHaveValue(17);

    fireEvent.click(
      within(scoreDialog).getByRole('button', { name: '上段 21' }),
    );
    fireEvent.click(
      within(scoreDialog).getByRole('button', { name: '下段 +1' }),
    );
    fireEvent.click(within(scoreDialog).getByRole('button', { name: '保存' }));

    expect(onSave).toHaveBeenCalledWith(0, 'r0-C1', 21, 18);
    expect(onClose).toHaveBeenCalledTimes(1);

    fireEvent.click(
      within(scoreDialog).getByRole('button', { name: 'スコア削除' }),
    );
    expect(onClear).toHaveBeenCalledWith(0, 'r0-C1');
  });

  it('imports valid ?share= param on untouched session under StrictMode, strips query from URL, and handles invalid share tokens', () => {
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
      COPY.share.invalidShareBanner,
    );
    expect(screen.getByTestId('location-display')).toHaveTextContent('/match');

    fireEvent.click(screen.getByRole('button', { name: COPY.share.dismiss }));

    expect(screen.queryByRole('alert')).toBeNull();
  });

  it('prompts before overwriting an active session via ?share= under StrictMode, preserves on cancel, and supports undo after confirm', () => {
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

  it('redirects unknown routes with ?share= cleanly to /match under StrictMode while preserving banner and confirm dialog state', () => {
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
        <MemoryRouter initialEntries={[`/unknown?share=${encoded}`]}>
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
        <MemoryRouter initialEntries={[`/unknown-path?share=${encoded}`]}>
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

      firstSentinel.released = true;

      for (const listener of releaseListeners) {
        listener();
      }

      vi.setSystemTime(Date.now() + 2000);
      visibilityStateValue = 'visible';

      await act(async () => {
        document.dispatchEvent(new Event('visibilitychange'));
        await Promise.resolve();
      });

      expect(useSessionStore.getState().timerRemainingSeconds).toBe(3);
      expect(useSessionStore.getState().timerRunning).toBe(true);
      expect(requestWakeLockMock).toHaveBeenCalledTimes(2);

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

  it('stops running timer on hidden visibilitychange after timerEndsAt, persists zero, releases WakeLock, and triggers feedback once on visible return', async () => {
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

      vi.setSystemTime(Date.now() + 6000);
      visibilityStateValue = 'hidden';

      await act(async () => {
        document.dispatchEvent(new Event('visibilitychange'));
        await Promise.resolve();
      });

      expect(useSessionStore.getState().timerRemainingSeconds).toBe(0);
      expect(useSessionStore.getState().timerRunning).toBe(false);
      expect(useSessionStore.getState().timerEndsAt).toBeNull();
      expect(releaseMock).toHaveBeenCalledTimes(1);
      expect(vibrateMock).not.toHaveBeenCalled();

      const stored = JSON.parse(
        localStorage.getItem(SESSION_STORAGE_KEY) ?? '{}',
      ) as { state?: Record<string, unknown> };

      expect(stored.state?.['timerRemainingSeconds']).toBe(0);

      visibilityStateValue = 'visible';

      await act(async () => {
        document.dispatchEvent(new Event('visibilitychange'));
        await Promise.resolve();
      });

      expect(vibrateMock).toHaveBeenCalledTimes(1);
      expect(vibrateMock).toHaveBeenCalledWith([180, 90, 180]);
      expect(requestWakeLockMock).toHaveBeenCalledTimes(1);

      await act(async () => {
        document.dispatchEvent(new Event('visibilitychange'));
        window.dispatchEvent(new Event('pageshow'));
        await Promise.resolve();
      });

      expect(vibrateMock).toHaveBeenCalledTimes(1);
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

  it('stops running timer on pagehide after timerEndsAt without vibrating and triggers feedback once across pageshow and visibilitychange return', async () => {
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

      vi.setSystemTime(Date.now() + 2000);
      visibilityStateValue = 'hidden';

      await act(async () => {
        document.dispatchEvent(new Event('visibilitychange'));
        await Promise.resolve();
      });

      expect(useSessionStore.getState().timerRemainingSeconds).toBe(3);
      expect(useSessionStore.getState().timerRunning).toBe(true);
      expect(useSessionStore.getState().timerEndsAt).not.toBeNull();
      expect(vibrateMock).not.toHaveBeenCalled();

      vi.setSystemTime(Date.now() + 4000);

      await act(async () => {
        window.dispatchEvent(new Event('pagehide'));
        await Promise.resolve();
      });

      expect(useSessionStore.getState().timerRemainingSeconds).toBe(0);
      expect(useSessionStore.getState().timerRunning).toBe(false);
      expect(useSessionStore.getState().timerEndsAt).toBeNull();
      expect(releaseMock).toHaveBeenCalledTimes(1);
      expect(vibrateMock).not.toHaveBeenCalled();

      visibilityStateValue = 'visible';

      await act(async () => {
        window.dispatchEvent(new Event('pageshow'));
        document.dispatchEvent(new Event('visibilitychange'));
        await Promise.resolve();
      });

      expect(vibrateMock).toHaveBeenCalledTimes(1);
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

  it('suppresses deferred time-up feedback when timer is reset before returning to visible', async () => {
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

      vi.setSystemTime(Date.now() + 6000);
      visibilityStateValue = 'hidden';

      await act(async () => {
        document.dispatchEvent(new Event('visibilitychange'));
        await Promise.resolve();
      });

      expect(useSessionStore.getState().timerRemainingSeconds).toBe(0);
      expect(useSessionStore.getState().timerRunning).toBe(false);
      expect(vibrateMock).not.toHaveBeenCalled();

      act(() => {
        useSessionStore.getState().resetTimer();
      });

      expect(useSessionStore.getState().timerRemainingSeconds).toBe(600);

      visibilityStateValue = 'visible';

      await act(async () => {
        document.dispatchEvent(new Event('visibilitychange'));
        window.dispatchEvent(new Event('pageshow'));
        await Promise.resolve();
      });

      expect(vibrateMock).not.toHaveBeenCalled();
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
    expect(screen.getByText(COPY.errorBoundary.title)).toBeVisible();
    expect(screen.getByText('Boom render error')).toBeVisible();

    shouldThrow = false;

    fireEvent.click(
      screen.getByRole('button', { name: COPY.errorBoundary.resetCta }),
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
    expect(screen.getByText(COPY.errorBoundary.title)).toBeVisible();
    expect(screen.queryByText('string failure')).toBeNull();
    expect(consoleErrorSpy).toHaveBeenCalled();
  });

  it('contains route crashes inside inline ErrorBoundary in AppShell and recovers on route navigation', () => {
    const consoleErrorSpy = vi
      .spyOn(console, 'error')
      .mockImplementation(() => undefined);

    function CrashingMatchRoute(): never {
      throw new Error('Route crashed');
    }

    render(
      <MemoryRouter initialEntries={['/match']}>
        <Link to="/">Back to Setup</Link>
        <Routes>
          <Route path="/" element={<AppShell />}>
            <Route
              index
              element={<div data-testid="recovered-setup">Setup OK</div>}
            />
            <Route path="match" element={<CrashingMatchRoute />} />
          </Route>
        </Routes>
      </MemoryRouter>,
    );

    const alert = screen.getByRole('alert');

    expect(alert).toBeVisible();
    expect(alert.parentElement?.className).toContain(
      'pt-[max(1rem,env(safe-area-inset-top))]',
    );
    expect(alert.parentElement?.className).toContain(
      'pr-[max(1rem,env(safe-area-inset-right))]',
    );
    expect(alert.parentElement?.className).toContain('pb-4');
    expect(alert.parentElement?.className).toContain(
      'pl-[max(1rem,env(safe-area-inset-left))]',
    );
    expect(alert.parentElement?.className).not.toContain('px-4');
    expect(alert.parentElement?.className).not.toContain('min-h-dvh');
    expect(screen.getByText(COPY.errorBoundary.title)).toBeVisible();
    expect(screen.getByText('Route crashed')).toBeVisible();

    fireEvent.click(screen.getByRole('link', { name: 'Back to Setup' }));

    expect(screen.getByTestId('recovered-setup')).toBeVisible();
    expect(screen.queryByRole('alert')).toBeNull();
    expect(consoleErrorSpy).toHaveBeenCalled();
  });
});
