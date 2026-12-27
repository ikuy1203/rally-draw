import { afterEach, describe, expect, it, vi } from 'vitest';
import { playTimerChime, unlockTimerAudio } from '../timerAudio';

interface ControlledAudioMock {
  state: AudioContextState;
  currentTime: number;
  readonly resumeMock: ReturnType<typeof vi.fn<() => Promise<void>>>;
  readonly oscillatorStartMock: ReturnType<
    typeof vi.fn<(when?: number) => void>
  >;
  readonly oscillatorStopMock: ReturnType<
    typeof vi.fn<(when?: number) => void>
  >;
  readonly restore: () => void;
}

function installControlledAudioContext(options: {
  initialState: AudioContextState;
  resumeImplementation?: () => Promise<void>;
}): ControlledAudioMock {
  const originalDescriptor = Object.getOwnPropertyDescriptor(
    window,
    'AudioContext',
  );
  const oscillatorStartMock = vi.fn<(when?: number) => void>();
  const oscillatorStopMock = vi.fn<(when?: number) => void>();

  const controller: ControlledAudioMock = {
    state: options.initialState,
    currentTime: 0,
    resumeMock: vi.fn<() => Promise<void>>(
      options.resumeImplementation ??
        (() => {
          controller.state = 'running';

          return Promise.resolve();
        }),
    ),
    oscillatorStartMock,
    oscillatorStopMock,
    restore: () => {
      controller.state = 'closed';

      if (originalDescriptor) {
        Object.defineProperty(window, 'AudioContext', originalDescriptor);
      } else {
        Reflect.deleteProperty(window, 'AudioContext');
      }
    },
  };

  const mockContext = {
    get state(): AudioContextState {
      return controller.state;
    },
    get currentTime(): number {
      return controller.currentTime;
    },
    destination: {},
    resume: controller.resumeMock,
    createOscillator: vi.fn(() => ({
      type: 'sine',
      frequency: {
        setValueAtTime: vi.fn(),
      },
      connect: vi.fn(),
      start: oscillatorStartMock,
      stop: oscillatorStopMock,
    })),
    createGain: vi.fn(() => ({
      gain: {
        setValueAtTime: vi.fn(),
        exponentialRampToValueAtTime: vi.fn(),
      },
      connect: vi.fn(),
    })),
  };

  Object.defineProperty(window, 'AudioContext', {
    configurable: true,
    value: vi.fn(function MockAudioContext() {
      return mockContext;
    }),
  });

  return controller;
}

describe('timerAudio', () => {
  let activeMock: ControlledAudioMock | null = null;

  afterEach(() => {
    activeMock?.restore();
    activeMock = null;
    vi.restoreAllMocks();
  });

  it('schedules chime tones immediately when AudioContext is already running', () => {
    activeMock = installControlledAudioContext({ initialState: 'running' });
    activeMock.currentTime = 1.5;

    playTimerChime();

    expect(activeMock.resumeMock).not.toHaveBeenCalled();
    expect(activeMock.oscillatorStartMock).toHaveBeenCalledTimes(2);
    expect(activeMock.oscillatorStartMock).toHaveBeenNthCalledWith(1, 1.5);
    expect(activeMock.oscillatorStartMock).toHaveBeenNthCalledWith(2, 1.68);
  });

  it('defers tone scheduling until context.resume() resolves when suspended', async () => {
    let resolveResume!: () => void;
    const resumePromise = new Promise<void>((resolve) => {
      resolveResume = resolve;
    });

    activeMock = installControlledAudioContext({
      initialState: 'suspended',
      resumeImplementation: () => resumePromise,
    });

    playTimerChime();

    expect(activeMock.resumeMock).toHaveBeenCalledTimes(1);
    expect(activeMock.oscillatorStartMock).not.toHaveBeenCalled();

    activeMock.state = 'running';
    activeMock.currentTime = 3.25;
    resolveResume();
    await Promise.resolve();
    await Promise.resolve();

    expect(activeMock.oscillatorStartMock).toHaveBeenCalledTimes(2);
    expect(activeMock.oscillatorStartMock).toHaveBeenNthCalledWith(1, 3.25);
    expect(activeMock.oscillatorStartMock).toHaveBeenNthCalledWith(2, 3.43);
  });

  it('does not schedule tones when resume() rejects or context closes before resolution', async () => {
    activeMock = installControlledAudioContext({
      initialState: 'suspended',
      resumeImplementation: () => Promise.reject(new Error('Autoplay blocked')),
    });

    playTimerChime();
    await Promise.resolve();
    await Promise.resolve();

    expect(activeMock.oscillatorStartMock).not.toHaveBeenCalled();

    activeMock.restore();

    activeMock = installControlledAudioContext({
      initialState: 'suspended',
      resumeImplementation: () => {
        if (activeMock) {
          activeMock.state = 'closed';
        }

        return Promise.resolve();
      },
    });

    playTimerChime();
    await Promise.resolve();
    await Promise.resolve();

    expect(activeMock.oscillatorStartMock).not.toHaveBeenCalled();
  });

  it('resumes a suspended AudioContext in unlockTimerAudio', () => {
    activeMock = installControlledAudioContext({ initialState: 'suspended' });

    unlockTimerAudio();

    expect(activeMock.resumeMock).toHaveBeenCalledTimes(1);
  });

  it('skips a pending deferred chime when unlockTimerAudio is called before resume() resolves', async () => {
    let resolveResume!: () => void;
    const resumePromise = new Promise<void>((resolve) => {
      resolveResume = resolve;
    });

    activeMock = installControlledAudioContext({
      initialState: 'suspended',
      resumeImplementation: () => resumePromise,
    });

    playTimerChime();
    unlockTimerAudio();

    activeMock.state = 'running';
    resolveResume();
    await Promise.resolve();
    await Promise.resolve();

    expect(activeMock.oscillatorStartMock).not.toHaveBeenCalled();
  });

  it('skips a pending deferred chime when resume() resolves after the staleness window', async () => {
    vi.useFakeTimers();

    try {
      let resolveResume!: () => void;
      const resumePromise = new Promise<void>((resolve) => {
        resolveResume = resolve;
      });

      activeMock = installControlledAudioContext({
        initialState: 'suspended',
        resumeImplementation: () => resumePromise,
      });

      playTimerChime();
      vi.advanceTimersByTime(2_500);

      activeMock.state = 'running';
      resolveResume();
      await Promise.resolve();
      await Promise.resolve();

      expect(activeMock.oscillatorStartMock).not.toHaveBeenCalled();
    } finally {
      vi.useRealTimers();
    }
  });
});
