type WindowWithWebkitAudio = Window & {
  readonly webkitAudioContext?: typeof AudioContext;
};

const MAX_DEFERRED_CHIME_DELAY_MS = 2_000;

let sharedAudioContext: AudioContext | null = null;
let chimeGeneration = 0;

function getSharedAudioContext(): AudioContext | null {
  if (typeof window === 'undefined') {
    return null;
  }

  if (sharedAudioContext && sharedAudioContext.state !== 'closed') {
    return sharedAudioContext;
  }

  try {
    const AudioCtx =
      window.AudioContext ??
      (window as WindowWithWebkitAudio).webkitAudioContext;

    if (!AudioCtx) {
      return null;
    }

    sharedAudioContext = new AudioCtx();

    return sharedAudioContext;
  } catch {
    return null;
  }
}

export function unlockTimerAudio(): void {
  // Invalidate any stale suspended chime promises from an earlier timer expiry
  // so resuming audio on a later user gesture never plays an outdated chime.
  chimeGeneration += 1;

  try {
    const context = getSharedAudioContext();

    if (context && context.state !== 'running') {
      void Promise.resolve(context.resume()).catch(() => undefined);
    }
  } catch {
    // Ignore autoplay restrictions or unsupported Web Audio environments
  }
}

function scheduleChimeTones(context: AudioContext): void {
  if (context.state !== 'running') {
    return;
  }

  const now = context.currentTime;

  const scheduleTone = (
    frequency: number,
    startOffset: number,
    duration: number,
  ): void => {
    const oscillator = context.createOscillator();
    const gain = context.createGain();
    oscillator.type = 'sine';
    oscillator.frequency.setValueAtTime(frequency, now + startOffset);
    gain.gain.setValueAtTime(0.0001, now + startOffset);
    gain.gain.exponentialRampToValueAtTime(0.14, now + startOffset + 0.02);
    gain.gain.exponentialRampToValueAtTime(
      0.0001,
      now + startOffset + duration,
    );
    oscillator.connect(gain);
    gain.connect(context.destination);
    oscillator.start(now + startOffset);
    oscillator.stop(now + startOffset + duration);
  };

  scheduleTone(880, 0, 0.18);
  scheduleTone(1046.5, 0.18, 0.28);
}

export function playTimerChime(): void {
  const requestGeneration = ++chimeGeneration;

  try {
    const context = getSharedAudioContext();

    if (!context) {
      return;
    }

    if (context.state === 'running') {
      scheduleChimeTones(context);

      return;
    }

    const requestedAt = Date.now();

    void Promise.resolve(context.resume())
      .then(() => {
        if (
          requestGeneration !== chimeGeneration ||
          Date.now() - requestedAt > MAX_DEFERRED_CHIME_DELAY_MS
        ) {
          return;
        }

        scheduleChimeTones(context);
      })
      .catch(() => undefined);
  } catch {
    // Ignore autoplay restrictions or unsupported Web Audio environments
  }
}
