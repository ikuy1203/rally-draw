import { vi } from 'vitest';

export function encodeRawSharePayload(payload: unknown): string {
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

export interface MockWakeLockSentinel {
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

export interface TimerBrowserMockOptions {
  readonly initialVisibilityState?: DocumentVisibilityState;
  readonly vibrate?: 'mock' | 'unsupported';
  readonly wakeLock?: 'mock' | 'unsupported';
  readonly wakeLockSentinels?: readonly MockWakeLockSentinel[];
  readonly audioContext?: 'mock' | 'unsupported';
  readonly initialAudioState?: AudioContextState;
}

const activePropertyRestorers: (() => void)[] = [];

export function drainActivePropertyRestorers(): void {
  while (activePropertyRestorers.length > 0) {
    const restore = activePropertyRestorers.pop();
    restore?.();
  }
}

export function defineRestorableProperty(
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

export function createMockWakeLockSentinel(): MockWakeLockSentinel {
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

export function setupTimerBrowserMocks(options: TimerBrowserMockOptions = {}) {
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
