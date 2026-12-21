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
import { playTimerChime } from '@/shared/lib/timerAudio';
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
  type SessionBackupSnapshot,
  SHARE_WIRE_VERSION,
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

function encodeRawSharePayload(payload: unknown): string {
  const bytes = new TextEncoder().encode(JSON.stringify(payload));
  let binary = '';

  for (const byte of bytes) {
    binary += String.fromCharCode(byte);
  }

  return btoa(binary)
    .replace(/\+/g, '-')
    .replace(/\//g, '_')
    .replace(/=+$/, '');
}

interface MockWakeLockSentinel {
  released: boolean;
  readonly type: 'screen';
  readonly release: ReturnType<typeof vi.fn<() => Promise<void>>>;
  onrelease: null;
  readonly addEventListener: ReturnType<
    typeof vi.fn<
      (
        type: string,
        listener: () => void,
        options?: boolean | AddEventListenerOptions,
      ) => void
    >
  >;
  readonly removeEventListener: ReturnType<
    typeof vi.fn<
      (
        type: string,
        listener: () => void,
        options?: boolean | EventListenerOptions,
      ) => void
    >
  >;
  readonly dispatchEvent: ReturnType<typeof vi.fn<(event: Event) => boolean>>;
  readonly triggerRelease: () => void;
}

interface TimerBrowserMockOptions {
  readonly initialVisibilityState?: DocumentVisibilityState;
  readonly vibrate?: 'mock' | 'unsupported';
  readonly wakeLock?: 'mock' | 'unsupported';
  readonly wakeLockSentinels?: readonly MockWakeLockSentinel[];
  readonly audioContext?: 'mock' | 'unsupported';
  readonly initialAudioState?: AudioContextState;
}

const activePropertyRestorers: (() => void)[] = [];

function defineRestorableProperty(
  target: object,
  key: PropertyKey,
  descriptor: PropertyDescriptor,
): () => void {
  const originalDescriptor = Object.getOwnPropertyDescriptor(target, key);
  Object.defineProperty(target, key, {
    configurable: true,
    ...descriptor,
  });

  let restored = false;

  const restore = (): void => {
    if (restored) {
      return;
    }

    restored = true;

    if (originalDescriptor) {
      Object.defineProperty(target, key, originalDescriptor);
    } else {
      Reflect.deleteProperty(target, key);
    }
  };

  activePropertyRestorers.push(restore);

  return restore;
}

function createMockWakeLockSentinel(): MockWakeLockSentinel {
  const releaseListeners = new Map<
    () => void,
    { readonly once: boolean; readonly cleanupSignal?: () => void }
  >();

  const unregisterListener = (listener: () => void): void => {
    const entry = releaseListeners.get(listener);

    if (!entry) {
      return;
    }

    releaseListeners.delete(listener);
    entry.cleanupSignal?.();
  };

  const sentinel: MockWakeLockSentinel = {
    released: false,
    type: 'screen',
    release: vi.fn<() => Promise<void>>().mockResolvedValue(undefined),
    onrelease: null,
    addEventListener: vi.fn(
      (
        type: string,
        listener: () => void,
        options?: boolean | AddEventListenerOptions,
      ) => {
        if (type !== 'release' || releaseListeners.has(listener)) {
          return;
        }

        const listenerOptions =
          typeof options === 'object' && options !== null ? options : undefined;
        const signal = listenerOptions?.signal;

        if (signal?.aborted) {
          return;
        }

        let cleanupSignal: (() => void) | undefined;

        if (signal) {
          const onAbort = (): void => {
            unregisterListener(listener);
          };

          signal.addEventListener('abort', onAbort, { once: true });
          cleanupSignal = () => {
            signal.removeEventListener('abort', onAbort);
          };
        }

        releaseListeners.set(listener, {
          once: listenerOptions?.once === true,
          cleanupSignal,
        });
      },
    ),
    removeEventListener: vi.fn(
      (
        type: string,
        listener: () => void,
        _options?: boolean | EventListenerOptions,
      ) => {
        if (type === 'release') {
          unregisterListener(listener);
        }
      },
    ),
    dispatchEvent: vi.fn<(event: Event) => boolean>().mockReturnValue(true),
    triggerRelease: () => {
      sentinel.released = true;

      for (const [listener, entry] of Array.from(releaseListeners.entries())) {
        if (releaseListeners.get(listener) !== entry) {
          continue;
        }

        if (entry.once) {
          unregisterListener(listener);
        }

        listener();
      }
    },
  };

  return sentinel;
}

function setupTimerBrowserMocks(options: TimerBrowserMockOptions = {}) {
  let visibilityStateValue: DocumentVisibilityState =
    options.initialVisibilityState ?? 'visible';
  const restoreVisibilityState = defineRestorableProperty(
    document,
    'visibilityState',
    {
      get: () => visibilityStateValue,
    },
  );

  const vibrateMock = vi.fn().mockReturnValue(true);
  const restoreVibrate = defineRestorableProperty(
    navigator,
    'vibrate',
    options.vibrate === 'unsupported'
      ? { value: undefined }
      : { value: vibrateMock },
  );

  const [firstProvidedSentinel, ...restProvidedSentinels] =
    options.wakeLockSentinels ?? [];
  const primarySentinel = firstProvidedSentinel ?? createMockWakeLockSentinel();
  const queuedSentinels = [primarySentinel, ...restProvidedSentinels];
  const requestWakeLockMock = vi
    .fn<(type?: WakeLockType) => Promise<MockWakeLockSentinel>>()
    .mockImplementation(() => Promise.resolve(createMockWakeLockSentinel()));

  for (const sentinel of queuedSentinels) {
    requestWakeLockMock.mockResolvedValueOnce(sentinel);
  }

  const restoreWakeLock = defineRestorableProperty(
    navigator,
    'wakeLock',
    options.wakeLock === 'unsupported'
      ? { value: undefined }
      : { value: { request: requestWakeLockMock } },
  );

  const frequencySetValueAtTimeMock = vi.fn();
  const oscillatorStartMock = vi.fn();
  const oscillatorStopMock = vi.fn();
  const createOscillatorMock = vi.fn(() => ({
    type: 'sine',
    frequency: {
      setValueAtTime: frequencySetValueAtTimeMock,
    },
    connect: vi.fn(),
    start: oscillatorStartMock,
    stop: oscillatorStopMock,
  }));
  const createGainMock = vi.fn(() => ({
    gain: {
      setValueAtTime: vi.fn(),
      exponentialRampToValueAtTime: vi.fn(),
    },
    connect: vi.fn(),
  }));

  let audioState: AudioContextState = options.initialAudioState ?? 'suspended';
  const resumeMock = vi.fn(() => {
    audioState = 'running';

    return Promise.resolve();
  });
  const mockAudioContext = {
    get state(): AudioContextState {
      return audioState;
    },
    currentTime: 0,
    destination: {},
    resume: resumeMock,
    createOscillator: createOscillatorMock,
    createGain: createGainMock,
  };

  const AudioContextMock = vi.fn(function MockAudioContext() {
    return mockAudioContext;
  });

  const restoreAudioContext = defineRestorableProperty(
    window,
    'AudioContext',
    options.audioContext === 'unsupported'
      ? { value: undefined }
      : { value: AudioContextMock },
  );
  const restoreWebkitAudioContext =
    options.audioContext === 'unsupported'
      ? defineRestorableProperty(window, 'webkitAudioContext', {
          value: undefined,
        })
      : () => undefined;

  let audioClosed = false;

  const closeMockAudioContext = (): void => {
    if (audioClosed) {
      return;
    }

    audioClosed = true;
    audioState = 'closed';
  };

  // Close the mock AudioContext before restoring window.AudioContext so
  // timerAudio.ts drops its module-scoped singleton between tests.
  activePropertyRestorers.push(closeMockAudioContext);

  const restore = (): void => {
    closeMockAudioContext();
    restoreWebkitAudioContext();
    restoreAudioContext();
    restoreWakeLock();
    restoreVibrate();
    restoreVisibilityState();
  };

  return {
    setVisibilityState: (nextState: DocumentVisibilityState): void => {
      visibilityStateValue = nextState;
    },
    vibrateMock,
    requestWakeLockMock,
    sentinel: primarySentinel,
    audio: {
      AudioContextMock,
      resumeMock,
      createOscillatorMock,
      createGainMock,
      frequencySetValueAtTimeMock,
      oscillatorStartMock,
      oscillatorStopMock,
    },
    restore,
  };
}

describe('AppShell, AppRoutes & Shared UI', () => {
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

        while (activePropertyRestorers.length > 0) {
          const restore = activePropertyRestorers.pop();
          restore?.();
        }
      } finally {
        vi.restoreAllMocks();
      }
    }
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
    defineRestorableProperty(navigator, 'clipboard', {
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

  it('shows invalid-share banner and preserves existing store when ?share= carries r: [] with 0 playable courts under StrictMode', () => {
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
          initialEntries={[`/match?share=${rawEmptyZeroCourtToken}`]}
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

  it('runs a single global timer interval, manages wakeLock, and triggers vibration and audio chime when reaching zero', async () => {
    vi.useFakeTimers();
    const { vibrateMock, requestWakeLockMock, sentinel, audio } =
      setupTimerBrowserMocks();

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
    expect(audio.oscillatorStartMock).not.toHaveBeenCalled();

    await act(async () => {
      vi.advanceTimersByTime(1000);
      await Promise.resolve();
    });

    expect(useSessionStore.getState().timerRemainingSeconds).toBe(0);
    expect(useSessionStore.getState().timerRunning).toBe(false);
    expect(vibrateMock).toHaveBeenCalledWith([180, 90, 180]);
    expect(audio.oscillatorStartMock).toHaveBeenCalledTimes(2);
    expect(sentinel.release).toHaveBeenCalledTimes(1);
  });

  it('reacquires WakeLock on visibilitychange after sentinel release and reconciles wall-clock timer', async () => {
    vi.useFakeTimers();
    const firstSentinel = createMockWakeLockSentinel();
    const secondSentinel = createMockWakeLockSentinel();
    const { setVisibilityState, vibrateMock, requestWakeLockMock, audio } =
      setupTimerBrowserMocks({
        wakeLockSentinels: [firstSentinel, secondSentinel],
      });

    const syncSpy = vi.spyOn(useSessionStore.getState(), 'syncTimerToStorage');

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

    setVisibilityState('hidden');
    act(() => {
      document.dispatchEvent(new Event('visibilitychange'));
    });

    expect(syncSpy).toHaveBeenCalledTimes(1);

    firstSentinel.triggerRelease();

    vi.setSystemTime(Date.now() + 2000);
    setVisibilityState('visible');

    await act(async () => {
      document.dispatchEvent(new Event('visibilitychange'));
      await Promise.resolve();
    });

    expect(useSessionStore.getState().timerRemainingSeconds).toBe(3);
    expect(useSessionStore.getState().timerRunning).toBe(true);
    expect(requestWakeLockMock).toHaveBeenCalledTimes(2);
    expect(vibrateMock).not.toHaveBeenCalled();
    expect(audio.oscillatorStartMock).not.toHaveBeenCalled();

    vi.setSystemTime(Date.now() + 4000);

    await act(async () => {
      document.dispatchEvent(new Event('visibilitychange'));
      await Promise.resolve();
    });

    expect(useSessionStore.getState().timerRemainingSeconds).toBe(0);
    expect(useSessionStore.getState().timerRunning).toBe(false);
    expect(vibrateMock).toHaveBeenCalledWith([180, 90, 180]);
    expect(audio.oscillatorStartMock).toHaveBeenCalledTimes(2);
  });

  it('stops running timer on hidden visibilitychange after timerEndsAt, persists zero, releases WakeLock, and triggers feedback once on visible return', async () => {
    vi.useFakeTimers();
    const {
      setVisibilityState,
      vibrateMock,
      requestWakeLockMock,
      sentinel,
      audio,
    } = setupTimerBrowserMocks();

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
    setVisibilityState('hidden');

    await act(async () => {
      document.dispatchEvent(new Event('visibilitychange'));
      await Promise.resolve();
    });

    expect(useSessionStore.getState().timerRemainingSeconds).toBe(0);
    expect(useSessionStore.getState().timerRunning).toBe(false);
    expect(useSessionStore.getState().timerEndsAt).toBeNull();
    expect(sentinel.release).toHaveBeenCalledTimes(1);
    expect(vibrateMock).not.toHaveBeenCalled();
    expect(audio.oscillatorStartMock).not.toHaveBeenCalled();

    const stored = JSON.parse(
      localStorage.getItem(SESSION_STORAGE_KEY) ?? '{}',
    ) as { state?: Record<string, unknown> };

    expect(stored.state?.['timerRemainingSeconds']).toBe(0);

    setVisibilityState('visible');

    await act(async () => {
      document.dispatchEvent(new Event('visibilitychange'));
      await Promise.resolve();
    });

    expect(vibrateMock).toHaveBeenCalledTimes(1);
    expect(vibrateMock).toHaveBeenCalledWith([180, 90, 180]);
    expect(audio.oscillatorStartMock).toHaveBeenCalledTimes(2);
    expect(requestWakeLockMock).toHaveBeenCalledTimes(1);

    await act(async () => {
      document.dispatchEvent(new Event('visibilitychange'));
      window.dispatchEvent(new Event('pageshow'));
      await Promise.resolve();
    });

    expect(vibrateMock).toHaveBeenCalledTimes(1);
    expect(audio.oscillatorStartMock).toHaveBeenCalledTimes(2);
  });

  it('stops running timer on pagehide after timerEndsAt without vibrating and triggers feedback once across pageshow and visibilitychange return', async () => {
    vi.useFakeTimers();
    const { setVisibilityState, vibrateMock, sentinel, audio } =
      setupTimerBrowserMocks();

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
    setVisibilityState('hidden');

    await act(async () => {
      document.dispatchEvent(new Event('visibilitychange'));
      await Promise.resolve();
    });

    expect(useSessionStore.getState().timerRemainingSeconds).toBe(3);
    expect(useSessionStore.getState().timerRunning).toBe(true);
    expect(useSessionStore.getState().timerEndsAt).not.toBeNull();
    expect(vibrateMock).not.toHaveBeenCalled();
    expect(audio.oscillatorStartMock).not.toHaveBeenCalled();

    vi.setSystemTime(Date.now() + 4000);

    await act(async () => {
      window.dispatchEvent(new Event('pagehide'));
      await Promise.resolve();
    });

    expect(useSessionStore.getState().timerRemainingSeconds).toBe(0);
    expect(useSessionStore.getState().timerRunning).toBe(false);
    expect(useSessionStore.getState().timerEndsAt).toBeNull();
    expect(sentinel.release).toHaveBeenCalledTimes(1);
    expect(vibrateMock).not.toHaveBeenCalled();
    expect(audio.oscillatorStartMock).not.toHaveBeenCalled();

    setVisibilityState('visible');

    await act(async () => {
      window.dispatchEvent(new Event('pageshow'));
      document.dispatchEvent(new Event('visibilitychange'));
      await Promise.resolve();
    });

    expect(vibrateMock).toHaveBeenCalledTimes(1);
    expect(vibrateMock).toHaveBeenCalledWith([180, 90, 180]);
    expect(audio.oscillatorStartMock).toHaveBeenCalledTimes(2);
  });

  it('suppresses deferred time-up feedback when timer is reset before returning to visible', async () => {
    vi.useFakeTimers();
    const { setVisibilityState, vibrateMock, audio } = setupTimerBrowserMocks();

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
    setVisibilityState('hidden');

    await act(async () => {
      document.dispatchEvent(new Event('visibilitychange'));
      await Promise.resolve();
    });

    expect(useSessionStore.getState().timerRemainingSeconds).toBe(0);
    expect(useSessionStore.getState().timerRunning).toBe(false);
    expect(vibrateMock).not.toHaveBeenCalled();
    expect(audio.oscillatorStartMock).not.toHaveBeenCalled();

    act(() => {
      useSessionStore.getState().resetTimer();
    });

    expect(useSessionStore.getState().timerRemainingSeconds).toBe(600);

    setVisibilityState('visible');

    await act(async () => {
      document.dispatchEvent(new Event('visibilitychange'));
      window.dispatchEvent(new Event('pageshow'));
      await Promise.resolve();
    });

    expect(vibrateMock).not.toHaveBeenCalled();
    expect(audio.oscillatorStartMock).not.toHaveBeenCalled();
  });

  it('delivers feedback once without reacquiring WakeLock on synchronous hidden-to-visible transition within a single act', async () => {
    vi.useFakeTimers();
    const {
      setVisibilityState,
      vibrateMock,
      requestWakeLockMock,
      sentinel,
      audio,
    } = setupTimerBrowserMocks();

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

    await act(async () => {
      setVisibilityState('hidden');
      document.dispatchEvent(new Event('visibilitychange'));
      sentinel.triggerRelease();
      setVisibilityState('visible');
      document.dispatchEvent(new Event('visibilitychange'));
      await Promise.resolve();
    });

    expect(useSessionStore.getState().timerRemainingSeconds).toBe(0);
    expect(useSessionStore.getState().timerRunning).toBe(false);
    expect(useSessionStore.getState().timerEndsAt).toBeNull();
    expect(vibrateMock).toHaveBeenCalledTimes(1);
    expect(vibrateMock).toHaveBeenCalledWith([180, 90, 180]);
    expect(audio.oscillatorStartMock).toHaveBeenCalledTimes(2);
    expect(requestWakeLockMock).toHaveBeenCalledTimes(1);
    expect(sentinel.released).toBe(true);
    expect(sentinel.release).not.toHaveBeenCalled();
  });

  it('plays AudioContext chime once on foreground return when navigator.vibrate and wakeLock are unsupported', async () => {
    vi.useFakeTimers();
    const { setVisibilityState, audio } = setupTimerBrowserMocks({
      vibrate: 'unsupported',
      wakeLock: 'unsupported',
      initialAudioState: 'suspended',
    });

    expect(Reflect.get(navigator, 'vibrate')).toBeUndefined();
    expect(Reflect.get(navigator, 'wakeLock')).toBeUndefined();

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
    setVisibilityState('hidden');

    await act(async () => {
      document.dispatchEvent(new Event('visibilitychange'));
      await Promise.resolve();
    });

    expect(useSessionStore.getState().timerRemainingSeconds).toBe(0);
    expect(useSessionStore.getState().timerRunning).toBe(false);
    expect(audio.AudioContextMock).not.toHaveBeenCalled();
    expect(audio.oscillatorStartMock).not.toHaveBeenCalled();

    setVisibilityState('visible');

    await act(async () => {
      document.dispatchEvent(new Event('visibilitychange'));
      await Promise.resolve();
    });

    expect(audio.AudioContextMock).toHaveBeenCalledTimes(1);
    expect(audio.resumeMock).toHaveBeenCalledTimes(1);
    expect(audio.createOscillatorMock).toHaveBeenCalledTimes(2);
    expect(audio.frequencySetValueAtTimeMock).toHaveBeenNthCalledWith(
      1,
      880,
      0,
    );
    expect(audio.frequencySetValueAtTimeMock).toHaveBeenNthCalledWith(
      2,
      1046.5,
      0.18,
    );
    expect(audio.oscillatorStartMock).toHaveBeenCalledTimes(2);
    expect(audio.oscillatorStopMock).toHaveBeenCalledTimes(2);

    await act(async () => {
      document.dispatchEvent(new Event('visibilitychange'));
      window.dispatchEvent(new Event('pageshow'));
      await Promise.resolve();
    });

    expect(audio.oscillatorStartMock).toHaveBeenCalledTimes(2);
  });

  it('handles background expiry and foreground feedback once under StrictMode', async () => {
    vi.useFakeTimers();
    const {
      setVisibilityState,
      vibrateMock,
      requestWakeLockMock,
      sentinel,
      audio,
    } = setupTimerBrowserMocks();

    render(
      <StrictMode>
        <MemoryRouter initialEntries={['/match']}>
          <AppRoutes />
        </MemoryRouter>
      </StrictMode>,
    );

    await act(async () => {
      useSessionStore.setState({ timerRemainingSeconds: 5 });
      useSessionStore.getState().startTimer();
      await Promise.resolve();
    });

    expect(requestWakeLockMock).toHaveBeenCalledTimes(1);

    vi.setSystemTime(Date.now() + 6000);
    setVisibilityState('hidden');

    await act(async () => {
      document.dispatchEvent(new Event('visibilitychange'));
      await Promise.resolve();
    });

    expect(useSessionStore.getState().timerRemainingSeconds).toBe(0);
    expect(useSessionStore.getState().timerRunning).toBe(false);
    expect(sentinel.release).toHaveBeenCalledTimes(1);
    expect(vibrateMock).not.toHaveBeenCalled();
    expect(audio.oscillatorStartMock).not.toHaveBeenCalled();

    setVisibilityState('visible');

    await act(async () => {
      document.dispatchEvent(new Event('visibilitychange'));
      window.dispatchEvent(new Event('pageshow'));
      await Promise.resolve();
    });

    expect(vibrateMock).toHaveBeenCalledTimes(1);
    expect(vibrateMock).toHaveBeenCalledWith([180, 90, 180]);
    expect(audio.oscillatorStartMock).toHaveBeenCalledTimes(2);
  });

  it('suppresses stale feedback and fires only for the restarted timer when resetTimer(5) + startTimer() occurs before visible return', async () => {
    vi.useFakeTimers();
    const firstSentinel = createMockWakeLockSentinel();
    const secondSentinel = createMockWakeLockSentinel();
    const { setVisibilityState, vibrateMock, requestWakeLockMock, audio } =
      setupTimerBrowserMocks({
        wakeLockSentinels: [firstSentinel, secondSentinel],
      });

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
    setVisibilityState('hidden');

    await act(async () => {
      document.dispatchEvent(new Event('visibilitychange'));
      await Promise.resolve();
    });

    expect(useSessionStore.getState().timerRemainingSeconds).toBe(0);
    expect(useSessionStore.getState().timerRunning).toBe(false);
    expect(firstSentinel.release).toHaveBeenCalledTimes(1);
    expect(vibrateMock).not.toHaveBeenCalled();
    expect(audio.oscillatorStartMock).not.toHaveBeenCalled();

    await act(async () => {
      useSessionStore.getState().resetTimer(5);
      useSessionStore.getState().startTimer();
      await Promise.resolve();
    });

    expect(requestWakeLockMock).toHaveBeenCalledTimes(2);
    expect(useSessionStore.getState().timerRunning).toBe(true);
    expect(useSessionStore.getState().timerRemainingSeconds).toBe(5);

    vi.setSystemTime(Date.now() + 2000);
    setVisibilityState('visible');

    await act(async () => {
      document.dispatchEvent(new Event('visibilitychange'));
      window.dispatchEvent(new Event('pageshow'));
      await Promise.resolve();
    });

    expect(useSessionStore.getState().timerRemainingSeconds).toBe(3);
    expect(useSessionStore.getState().timerRunning).toBe(true);
    expect(vibrateMock).not.toHaveBeenCalled();
    expect(audio.oscillatorStartMock).not.toHaveBeenCalled();

    await act(async () => {
      vi.advanceTimersByTime(3000);
      await Promise.resolve();
    });

    expect(useSessionStore.getState().timerRemainingSeconds).toBe(0);
    expect(useSessionStore.getState().timerRunning).toBe(false);
    expect(secondSentinel.release).toHaveBeenCalledTimes(1);
    expect(vibrateMock).toHaveBeenCalledTimes(1);
    expect(vibrateMock).toHaveBeenCalledWith([180, 90, 180]);
    expect(audio.oscillatorStartMock).toHaveBeenCalledTimes(2);
  });

  it('prevents duplicate WakeLock requests while an acquisition is in-flight', async () => {
    vi.useFakeTimers();
    const { setVisibilityState, requestWakeLockMock } =
      setupTimerBrowserMocks();
    const sentinel = createMockWakeLockSentinel();
    let resolveRequest!: (value: MockWakeLockSentinel) => void;

    // Discard the default sentinel pre-queued by setupTimerBrowserMocks.
    requestWakeLockMock.mockReset();
    requestWakeLockMock.mockImplementationOnce(
      () =>
        new Promise<MockWakeLockSentinel>((resolve) => {
          resolveRequest = resolve;
        }),
    );

    render(
      <MemoryRouter initialEntries={['/match']}>
        <AppRoutes />
      </MemoryRouter>,
    );

    await act(async () => {
      useSessionStore.setState({ timerRemainingSeconds: 10 });
      useSessionStore.getState().startTimer();
      await Promise.resolve();
    });

    expect(requestWakeLockMock).toHaveBeenCalledTimes(1);

    setVisibilityState('visible');

    await act(async () => {
      document.dispatchEvent(new Event('visibilitychange'));
      await Promise.resolve();
    });

    expect(requestWakeLockMock).toHaveBeenCalledTimes(1);

    await act(async () => {
      resolveRequest(sentinel);
      await Promise.resolve();
    });

    await act(async () => {
      useSessionStore.getState().pauseTimer();
      await Promise.resolve();
    });

    expect(sentinel.release).toHaveBeenCalledTimes(1);
  });

  it('releases a WakeLock sentinel immediately if disposed while acquisition is in-flight', async () => {
    vi.useFakeTimers();
    const { requestWakeLockMock } = setupTimerBrowserMocks();
    const sentinel = createMockWakeLockSentinel();
    let resolveRequest!: (value: MockWakeLockSentinel) => void;

    // Discard the default sentinel pre-queued by setupTimerBrowserMocks.
    requestWakeLockMock.mockReset();
    requestWakeLockMock.mockImplementationOnce(
      () =>
        new Promise<MockWakeLockSentinel>((resolve) => {
          resolveRequest = resolve;
        }),
    );

    render(
      <MemoryRouter initialEntries={['/match']}>
        <AppRoutes />
      </MemoryRouter>,
    );

    await act(async () => {
      useSessionStore.setState({ timerRemainingSeconds: 10 });
      useSessionStore.getState().startTimer();
      await Promise.resolve();
    });

    expect(requestWakeLockMock).toHaveBeenCalledTimes(1);

    await act(async () => {
      useSessionStore.getState().pauseTimer();
      await Promise.resolve();
    });

    await act(async () => {
      resolveRequest(sentinel);
      await Promise.resolve();
    });

    expect(sentinel.release).toHaveBeenCalledTimes(1);
    expect(sentinel.addEventListener).not.toHaveBeenCalled();
  });

  it('resets acquiring state after a rejected WakeLock request and recovers on visible visibilitychange', async () => {
    vi.useFakeTimers();
    const { setVisibilityState, requestWakeLockMock } =
      setupTimerBrowserMocks();
    const sentinel = createMockWakeLockSentinel();

    // Discard the default sentinel pre-queued by setupTimerBrowserMocks.
    requestWakeLockMock.mockReset();
    requestWakeLockMock
      .mockRejectedValueOnce(new Error('NotAllowedError'))
      .mockResolvedValueOnce(sentinel);

    render(
      <MemoryRouter initialEntries={['/match']}>
        <AppRoutes />
      </MemoryRouter>,
    );

    await act(async () => {
      useSessionStore.setState({ timerRemainingSeconds: 10 });
      useSessionStore.getState().startTimer();
      await Promise.resolve();
    });

    expect(requestWakeLockMock).toHaveBeenCalledTimes(1);

    setVisibilityState('visible');

    await act(async () => {
      document.dispatchEvent(new Event('visibilitychange'));
      await Promise.resolve();
    });

    expect(requestWakeLockMock).toHaveBeenCalledTimes(2);

    await act(async () => {
      useSessionStore.getState().pauseTimer();
      await Promise.resolve();
    });

    expect(sentinel.release).toHaveBeenCalledTimes(1);
  });

  it('suppresses deferred time-up feedback when setTimerEnabled(false) runs while hidden at zero', async () => {
    vi.useFakeTimers();
    const { setVisibilityState, vibrateMock, audio } = setupTimerBrowserMocks();

    render(
      <MemoryRouter initialEntries={['/match']}>
        <AppRoutes />
      </MemoryRouter>,
    );

    await act(async () => {
      useSessionStore.getState().setTimerEnabled(true);
      useSessionStore.setState({ timerRemainingSeconds: 5 });
      useSessionStore.getState().startTimer();
      await Promise.resolve();
    });

    vi.setSystemTime(Date.now() + 6000);
    setVisibilityState('hidden');

    await act(async () => {
      document.dispatchEvent(new Event('visibilitychange'));
      await Promise.resolve();
    });

    act(() => {
      useSessionStore.getState().setTimerEnabled(false);
    });

    expect(useSessionStore.getState().timerEnabled).toBe(false);
    expect(useSessionStore.getState().timerRemainingSeconds).toBe(0);
    expect(useSessionStore.getState().timerRunning).toBe(false);

    setVisibilityState('visible');

    await act(async () => {
      document.dispatchEvent(new Event('visibilitychange'));
      window.dispatchEvent(new Event('pageshow'));
      await Promise.resolve();
    });

    expect(vibrateMock).not.toHaveBeenCalled();
    expect(audio.oscillatorStartMock).not.toHaveBeenCalled();
  });

  it('keeps deferred time-up feedback suppressed when setTimerEnabled(false) is followed by setTimerEnabled(true) while hidden at zero', async () => {
    vi.useFakeTimers();
    const { setVisibilityState, vibrateMock, audio } = setupTimerBrowserMocks();

    render(
      <MemoryRouter initialEntries={['/match']}>
        <AppRoutes />
      </MemoryRouter>,
    );

    await act(async () => {
      useSessionStore.getState().setTimerEnabled(true);
      useSessionStore.setState({ timerRemainingSeconds: 5 });
      useSessionStore.getState().startTimer();
      await Promise.resolve();
    });

    vi.setSystemTime(Date.now() + 6000);
    setVisibilityState('hidden');

    await act(async () => {
      document.dispatchEvent(new Event('visibilitychange'));
      await Promise.resolve();
    });

    expect(useSessionStore.getState().timerRemainingSeconds).toBe(0);
    expect(useSessionStore.getState().timerRunning).toBe(false);
    expect(vibrateMock).not.toHaveBeenCalled();
    expect(audio.oscillatorStartMock).not.toHaveBeenCalled();

    act(() => {
      useSessionStore.getState().setTimerEnabled(false);
      useSessionStore.getState().setTimerEnabled(true);
    });

    expect(useSessionStore.getState().timerEnabled).toBe(true);
    expect(useSessionStore.getState().timerRemainingSeconds).toBe(0);
    expect(useSessionStore.getState().timerRunning).toBe(false);

    setVisibilityState('visible');

    await act(async () => {
      document.dispatchEvent(new Event('visibilitychange'));
      window.dispatchEvent(new Event('pageshow'));
      await Promise.resolve();
    });

    expect(vibrateMock).not.toHaveBeenCalled();
    expect(audio.oscillatorStartMock).not.toHaveBeenCalled();
  });

  it('suppresses deferred time-up feedback when resetTimer(0) runs while hidden at zero', async () => {
    vi.useFakeTimers();
    const { setVisibilityState, vibrateMock, audio } = setupTimerBrowserMocks();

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
    setVisibilityState('hidden');

    await act(async () => {
      document.dispatchEvent(new Event('visibilitychange'));
      await Promise.resolve();
    });

    act(() => {
      useSessionStore.getState().resetTimer(0);
    });

    expect(useSessionStore.getState().timerRemainingSeconds).toBe(0);
    expect(useSessionStore.getState().timerRunning).toBe(false);

    setVisibilityState('visible');

    await act(async () => {
      document.dispatchEvent(new Event('visibilitychange'));
      window.dispatchEvent(new Event('pageshow'));
      await Promise.resolve();
    });

    expect(vibrateMock).not.toHaveBeenCalled();
    expect(audio.oscillatorStartMock).not.toHaveBeenCalled();
  });

  it('suppresses deferred time-up feedback when updateSetup({ timerSeconds: 0 }) runs while hidden at zero', async () => {
    vi.useFakeTimers();
    const { setVisibilityState, vibrateMock, audio } = setupTimerBrowserMocks();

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
    setVisibilityState('hidden');

    await act(async () => {
      document.dispatchEvent(new Event('visibilitychange'));
      await Promise.resolve();
    });

    act(() => {
      useSessionStore.getState().updateSetup({ timerSeconds: 0 });
    });

    expect(useSessionStore.getState().config.timerSeconds).toBe(0);
    expect(useSessionStore.getState().timerRemainingSeconds).toBe(0);
    expect(useSessionStore.getState().timerRunning).toBe(false);

    setVisibilityState('visible');

    await act(async () => {
      document.dispatchEvent(new Event('visibilitychange'));
      window.dispatchEvent(new Event('pageshow'));
      await Promise.resolve();
    });

    expect(vibrateMock).not.toHaveBeenCalled();
    expect(audio.oscillatorStartMock).not.toHaveBeenCalled();
  });

  it('suppresses deferred time-up feedback when importSharedSession imports a 0-second session while hidden', async () => {
    vi.useFakeTimers();
    const { setVisibilityState, vibrateMock, audio } = setupTimerBrowserMocks();

    const encodedZeroTimer = encodeSessionShare({
      config: {
        mode: 'singles',
        courtIds: ['C1'],
        targetRounds: 4,
        timerSeconds: 0,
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
    setVisibilityState('hidden');

    await act(async () => {
      document.dispatchEvent(new Event('visibilitychange'));
      await Promise.resolve();
    });

    let imported = false;
    act(() => {
      imported = useSessionStore
        .getState()
        .importSharedSession(encodedZeroTimer);
    });

    expect(imported).toBe(true);
    expect(useSessionStore.getState().config.timerSeconds).toBe(0);
    expect(useSessionStore.getState().timerRemainingSeconds).toBe(0);
    expect(useSessionStore.getState().timerRunning).toBe(false);

    setVisibilityState('visible');

    await act(async () => {
      document.dispatchEvent(new Event('visibilitychange'));
      window.dispatchEvent(new Event('pageshow'));
      await Promise.resolve();
    });

    expect(vibrateMock).not.toHaveBeenCalled();
    expect(audio.oscillatorStartMock).not.toHaveBeenCalled();
  });

  it('suppresses deferred time-up feedback when restorePreviousSession restores a 0-second backup while hidden', async () => {
    vi.useFakeTimers();
    const { setVisibilityState, vibrateMock, audio } = setupTimerBrowserMocks();

    useSessionStore.getState().updatePlayer('p1', { name: 'バックアップ選手' });
    useSessionStore.getState().resetTimer(0);

    const encodedShare = encodeSessionShare({
      config: {
        mode: 'singles',
        courtIds: ['C1'],
        targetRounds: 4,
        timerSeconds: 5,
        balanceTiers: false,
        seed: 7,
      },
      players: [
        { id: 'p1', number: 1, name: 'Tanaka', tier: 'A', active: true },
        { id: 'p2', number: 2, name: 'Sato', tier: 'B', active: true },
      ],
      currentRoundIndex: 0,
    });

    expect(useSessionStore.getState().importSharedSession(encodedShare)).toBe(
      true,
    );

    const zeroTimerBackup = useSessionStore.getState().previousSessionBackup;

    expect(zeroTimerBackup?.timerRemainingSeconds).toBe(0);

    render(
      <MemoryRouter initialEntries={['/match']}>
        <AppRoutes />
      </MemoryRouter>,
    );

    await act(async () => {
      useSessionStore.getState().startTimer();
      // startTimer() clears previousSessionBackup; re-inject the 0-second backup
      // so restorePreviousSession() can be exercised after hidden expiry.
      useSessionStore.setState({ previousSessionBackup: zeroTimerBackup });
      await Promise.resolve();
    });

    vi.setSystemTime(Date.now() + 6000);
    setVisibilityState('hidden');

    await act(async () => {
      document.dispatchEvent(new Event('visibilitychange'));
      await Promise.resolve();
    });

    let restored = false;
    act(() => {
      restored = useSessionStore.getState().restorePreviousSession();
    });

    expect(restored).toBe(true);
    expect(useSessionStore.getState().players[0]?.name).toBe(
      'バックアップ選手',
    );
    expect(useSessionStore.getState().timerRemainingSeconds).toBe(0);
    expect(useSessionStore.getState().timerRunning).toBe(false);

    setVisibilityState('visible');

    await act(async () => {
      document.dispatchEvent(new Event('visibilitychange'));
      window.dispatchEvent(new Event('pageshow'));
      await Promise.resolve();
    });

    expect(vibrateMock).not.toHaveBeenCalled();
    expect(audio.oscillatorStartMock).not.toHaveBeenCalled();
  });

  it('does not suppress deferred time-up feedback when unrelated store fields update while hidden', async () => {
    vi.useFakeTimers();
    const { setVisibilityState, vibrateMock, audio } = setupTimerBrowserMocks();

    render(
      <MemoryRouter initialEntries={['/match']}>
        <AppRoutes />
      </MemoryRouter>,
    );

    const initialState = useSessionStore.getState();
    const backup: SessionBackupSnapshot = {
      players: initialState.players,
      config: initialState.config,
      rounds: initialState.rounds,
      currentRoundIndex: initialState.currentRoundIndex,
      highlightedPlayerId: initialState.highlightedPlayerId,
      timerEnabled: initialState.timerEnabled,
      timerRemainingSeconds: initialState.timerRemainingSeconds,
      nextPlayerSeq: initialState.nextPlayerSeq,
      playedRoundIndices: initialState.playedRoundIndices,
    };

    await act(async () => {
      useSessionStore.setState({ timerRemainingSeconds: 5 });
      useSessionStore.getState().startTimer();
      // startTimer() clears previousSessionBackup and clearSessionBackup()
      // early-returns when it is null, so seed a backup to guarantee a store update.
      useSessionStore.setState({ previousSessionBackup: backup });
      await Promise.resolve();
    });

    vi.setSystemTime(Date.now() + 6000);
    setVisibilityState('hidden');

    await act(async () => {
      document.dispatchEvent(new Event('visibilitychange'));
      await Promise.resolve();
    });

    expect(useSessionStore.getState().timerRemainingSeconds).toBe(0);
    expect(useSessionStore.getState().timerRunning).toBe(false);
    expect(useSessionStore.getState().previousSessionBackup).not.toBeNull();
    expect(vibrateMock).not.toHaveBeenCalled();
    expect(audio.oscillatorStartMock).not.toHaveBeenCalled();

    const subscriberSpy = vi.fn();
    const unsubscribe = useSessionStore.subscribe(subscriberSpy);

    try {
      act(() => {
        useSessionStore.getState().setHighlightedPlayer('p1');
        useSessionStore.getState().setRound(1);
        useSessionStore.getState().clearSessionBackup();
        useSessionStore.getState().syncTimerToStorage();
      });

      expect(useSessionStore.getState().highlightedPlayerId).toBe('p1');
      expect(useSessionStore.getState().currentRoundIndex).toBe(1);
      expect(useSessionStore.getState().previousSessionBackup).toBeNull();
      expect(useSessionStore.getState().timerRemainingSeconds).toBe(0);
      expect(useSessionStore.getState().timerRunning).toBe(false);
      expect(subscriberSpy).toHaveBeenCalledTimes(4);
      expect(vibrateMock).not.toHaveBeenCalled();
      expect(audio.oscillatorStartMock).not.toHaveBeenCalled();
    } finally {
      unsubscribe();
    }

    setVisibilityState('visible');

    await act(async () => {
      document.dispatchEvent(new Event('visibilitychange'));
      await Promise.resolve();
    });

    expect(vibrateMock).toHaveBeenCalledTimes(1);
    expect(vibrateMock).toHaveBeenCalledWith([180, 90, 180]);
    expect(audio.oscillatorStartMock).toHaveBeenCalledTimes(2);

    await act(async () => {
      document.dispatchEvent(new Event('visibilitychange'));
      window.dispatchEvent(new Event('pageshow'));
      await Promise.resolve();
    });

    expect(vibrateMock).toHaveBeenCalledTimes(1);
    expect(audio.oscillatorStartMock).toHaveBeenCalledTimes(2);
  });

  it('restores browser property descriptors and evicts timerAudio singleton across setupTimerBrowserMocks lifecycles', () => {
    const target: Record<string, unknown> = {};
    Object.defineProperty(target, 'existing', {
      value: 'original',
      writable: false,
      enumerable: true,
      configurable: true,
    });
    const originalExistingDescriptor = Object.getOwnPropertyDescriptor(
      target,
      'existing',
    );
    const restoreExisting = defineRestorableProperty(target, 'existing', {
      value: 'mocked',
      writable: true,
    });

    expect(target['existing']).toBe('mocked');

    restoreExisting();

    expect(Object.getOwnPropertyDescriptor(target, 'existing')).toEqual(
      originalExistingDescriptor,
    );

    const restoreAdded = defineRestorableProperty(target, 'added', {
      value: 42,
    });

    expect(target['added']).toBe(42);

    restoreAdded();

    expect(Object.getOwnPropertyDescriptor(target, 'added')).toBeUndefined();

    const snapshotDescriptors = () => ({
      visibilityState: Object.getOwnPropertyDescriptor(
        document,
        'visibilityState',
      ),
      vibrate: Object.getOwnPropertyDescriptor(navigator, 'vibrate'),
      wakeLock: Object.getOwnPropertyDescriptor(navigator, 'wakeLock'),
      audioContext: Object.getOwnPropertyDescriptor(window, 'AudioContext'),
      webkitAudioContext: Object.getOwnPropertyDescriptor(
        window,
        'webkitAudioContext',
      ),
    });
    const originalDescriptors = snapshotDescriptors();

    const firstMock = setupTimerBrowserMocks();

    expect(
      Object.getOwnPropertyDescriptor(document, 'visibilityState'),
    ).toMatchObject({
      get: expect.any(Function) as unknown,
    });
    expect(Object.getOwnPropertyDescriptor(navigator, 'vibrate')?.value).toBe(
      firstMock.vibrateMock,
    );
    expect(
      Object.getOwnPropertyDescriptor(navigator, 'wakeLock')?.value,
    ).toBeDefined();
    expect(Object.getOwnPropertyDescriptor(window, 'AudioContext')?.value).toBe(
      firstMock.audio.AudioContextMock,
    );

    playTimerChime();
    playTimerChime();

    expect(firstMock.audio.AudioContextMock).toHaveBeenCalledTimes(1);
    expect(firstMock.audio.resumeMock).toHaveBeenCalledTimes(1);
    expect(firstMock.audio.oscillatorStartMock).toHaveBeenCalledTimes(4);

    firstMock.restore();

    expect(snapshotDescriptors()).toEqual(originalDescriptors);

    playTimerChime();

    expect(firstMock.audio.oscillatorStartMock).toHaveBeenCalledTimes(4);

    const secondMock = setupTimerBrowserMocks();
    playTimerChime();

    expect(secondMock.audio.AudioContextMock).toHaveBeenCalledTimes(1);
    expect(secondMock.audio.oscillatorStartMock).toHaveBeenCalledTimes(2);
    expect(firstMock.audio.oscillatorStartMock).toHaveBeenCalledTimes(4);

    secondMock.restore();

    expect(snapshotDescriptors()).toEqual(originalDescriptors);

    const restoreDummyAudioContext = defineRestorableProperty(
      window,
      'AudioContext',
      { value: vi.fn() },
    );
    const restoreDummyWebkitAudioContext = defineRestorableProperty(
      window,
      'webkitAudioContext',
      { value: vi.fn() },
    );
    const dummyDescriptors = {
      audioContext: Object.getOwnPropertyDescriptor(window, 'AudioContext'),
      webkitAudioContext: Object.getOwnPropertyDescriptor(
        window,
        'webkitAudioContext',
      ),
    };

    const unsupportedMock = setupTimerBrowserMocks({
      audioContext: 'unsupported',
    });

    expect(Reflect.get(window, 'AudioContext')).toBeUndefined();
    expect(Reflect.get(window, 'webkitAudioContext')).toBeUndefined();
    expect(
      Object.getOwnPropertyDescriptor(window, 'AudioContext'),
    ).toMatchObject({ value: undefined });
    expect(
      Object.getOwnPropertyDescriptor(window, 'webkitAudioContext'),
    ).toMatchObject({ value: undefined });

    unsupportedMock.restore();

    expect(snapshotDescriptors().audioContext).toEqual(
      dummyDescriptors.audioContext,
    );
    expect(snapshotDescriptors().webkitAudioContext).toEqual(
      dummyDescriptors.webkitAudioContext,
    );

    restoreDummyWebkitAudioContext();
    restoreDummyAudioContext();

    expect(snapshotDescriptors()).toEqual(originalDescriptors);
  });

  it('isolates fallback WakeLock sentinels and honors AddEventListenerOptions in createMockWakeLockSentinel', async () => {
    const defaultMock = setupTimerBrowserMocks();
    const defaultFirst = await defaultMock.requestWakeLockMock('screen');
    const defaultSecond = await defaultMock.requestWakeLockMock('screen');
    const defaultThird = await defaultMock.requestWakeLockMock('screen');

    expect(defaultFirst).toBe(defaultMock.sentinel);
    expect(defaultSecond).not.toBe(defaultMock.sentinel);
    expect(defaultThird).not.toBe(defaultSecond);
    expect(defaultThird).not.toBe(defaultMock.sentinel);

    defaultMock.sentinel.triggerRelease();

    expect(defaultMock.sentinel.released).toBe(true);
    expect(defaultSecond.released).toBe(false);
    expect(defaultThird.released).toBe(false);

    defaultMock.restore();

    const suppliedSentinel = createMockWakeLockSentinel();
    const suppliedMock = setupTimerBrowserMocks({
      wakeLockSentinels: [suppliedSentinel],
    });
    const suppliedFirst = await suppliedMock.requestWakeLockMock('screen');
    const suppliedSecond = await suppliedMock.requestWakeLockMock('screen');
    const suppliedThird = await suppliedMock.requestWakeLockMock('screen');

    expect(suppliedFirst).toBe(suppliedSentinel);
    expect(suppliedSecond).not.toBe(suppliedSentinel);
    expect(suppliedThird).not.toBe(suppliedSecond);
    expect(suppliedThird).not.toBe(suppliedSentinel);

    suppliedSentinel.triggerRelease();

    expect(suppliedSentinel.released).toBe(true);
    expect(suppliedSecond.released).toBe(false);
    expect(suppliedThird.released).toBe(false);

    suppliedMock.restore();

    const testSentinel = createMockWakeLockSentinel();
    const persistentListener = vi.fn();
    const onceListener = vi.fn();
    const activeSignalListener = vi.fn();
    const onceAndSignalListener = vi.fn();
    const abortedBeforeReleaseListener = vi.fn();
    const preAbortedListener = vi.fn();
    const removedListener = vi.fn();
    const activeController = new AbortController();
    const combinedController = new AbortController();
    const preReleaseAbortController = new AbortController();
    const alreadyAbortedController = new AbortController();
    alreadyAbortedController.abort();

    testSentinel.addEventListener('release', persistentListener);
    testSentinel.addEventListener('release', onceListener, { once: true });
    testSentinel.addEventListener('release', activeSignalListener, {
      signal: activeController.signal,
    });
    testSentinel.addEventListener('release', onceAndSignalListener, {
      once: true,
      signal: combinedController.signal,
    });
    testSentinel.addEventListener('release', abortedBeforeReleaseListener, {
      once: true,
      signal: preReleaseAbortController.signal,
    });
    testSentinel.addEventListener('release', preAbortedListener, {
      signal: alreadyAbortedController.signal,
    });
    testSentinel.addEventListener('release', removedListener);
    testSentinel.removeEventListener('release', removedListener);

    preReleaseAbortController.abort();
    testSentinel.triggerRelease();

    expect(persistentListener).toHaveBeenCalledTimes(1);
    expect(onceListener).toHaveBeenCalledTimes(1);
    expect(activeSignalListener).toHaveBeenCalledTimes(1);
    expect(onceAndSignalListener).toHaveBeenCalledTimes(1);
    expect(abortedBeforeReleaseListener).not.toHaveBeenCalled();
    expect(preAbortedListener).not.toHaveBeenCalled();
    expect(removedListener).not.toHaveBeenCalled();

    activeController.abort();
    combinedController.abort();
    testSentinel.triggerRelease();

    expect(persistentListener).toHaveBeenCalledTimes(2);
    expect(onceListener).toHaveBeenCalledTimes(1);
    expect(activeSignalListener).toHaveBeenCalledTimes(1);
    expect(onceAndSignalListener).toHaveBeenCalledTimes(1);
    expect(abortedBeforeReleaseListener).not.toHaveBeenCalled();
    expect(preAbortedListener).not.toHaveBeenCalled();
    expect(removedListener).not.toHaveBeenCalled();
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
