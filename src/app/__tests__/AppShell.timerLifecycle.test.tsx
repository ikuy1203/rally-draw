import { StrictMode } from 'react';
import { MemoryRouter } from 'react-router';
import { act, cleanup, render } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { AppRoutes } from '@/app/router';
import {
  createInitialSessionState,
  encodeSessionShare,
  SESSION_STORAGE_KEY,
  type SessionBackupSnapshot,
  useSessionStore,
} from '@/state';
import {
  createMockWakeLockSentinel,
  drainActivePropertyRestorers,
  setupTimerBrowserMocks,
} from './timerBrowserMocks';

vi.mock('@/features/setup', () => ({
  SetupPage: () => <div data-testid="mock-setup-page">Setup Page</div>,
}));

vi.mock('@/features/match', () => ({
  MatchPage: () => <div data-testid="mock-match-page">Match Page</div>,
}));

describe('AppShell timer reconciliation & deferred time-up feedback', () => {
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
});
