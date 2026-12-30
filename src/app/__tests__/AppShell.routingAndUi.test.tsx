import { useState } from 'react';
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
  useSessionStore,
} from '@/state';
import {
  defineRestorableProperty,
  drainActivePropertyRestorers,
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

describe('AppShell routing, Shared UI & ErrorBoundary', () => {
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
      [
        '/non-existent-route?foo=1#details',
        '/?foo=1#details',
        'mock-setup-page',
      ],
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
    expect(parsedUrl.search).toBe('');
    expect(parsedUrl.hash).toMatch(/^#share=[A-Za-z0-9_-]+$/);

    const encodedToken =
      new URLSearchParams(parsedUrl.hash.slice(1)).get('share') ?? '';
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
