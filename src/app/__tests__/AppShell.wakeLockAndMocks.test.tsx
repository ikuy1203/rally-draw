import { MemoryRouter } from 'react-router';
import { act, cleanup, render } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { AppRoutes } from '@/app/router';
import { playTimerChime } from '@/shared/lib/timerAudio';
import { createInitialSessionState, useSessionStore } from '@/state';
import {
  createMockWakeLockSentinel,
  defineRestorableProperty,
  drainActivePropertyRestorers,
  type MockWakeLockSentinel,
  setupTimerBrowserMocks,
} from './timerBrowserMocks';

vi.mock('@/features/setup', () => ({
  SetupPage: () => <div data-testid="mock-setup-page">Setup Page</div>,
}));

vi.mock('@/features/match', () => ({
  MatchPage: () => <div data-testid="mock-match-page">Match Page</div>,
}));

describe('AppShell WakeLock lifecycle & browser mock harness', () => {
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

  it('restores browser property descriptors and evicts timerAudio singleton across setupTimerBrowserMocks lifecycles', async () => {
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
    await Promise.resolve();
    playTimerChime();

    expect(firstMock.audio.AudioContextMock).toHaveBeenCalledTimes(1);
    expect(firstMock.audio.resumeMock).toHaveBeenCalledTimes(1);
    expect(firstMock.audio.oscillatorStartMock).toHaveBeenCalledTimes(4);

    firstMock.restore();

    expect(snapshotDescriptors()).toEqual(originalDescriptors);

    playTimerChime();
    await Promise.resolve();

    expect(firstMock.audio.oscillatorStartMock).toHaveBeenCalledTimes(4);

    const secondMock = setupTimerBrowserMocks();
    playTimerChime();
    await Promise.resolve();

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
});
