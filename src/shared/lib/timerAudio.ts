type WindowWithWebkitAudio = Window & {
  readonly webkitAudioContext?: typeof AudioContext;
};

let sharedAudioContext: AudioContext | null = null;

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
  try {
    const context = getSharedAudioContext();

    if (context && context.state !== 'running') {
      void Promise.resolve(context.resume()).catch(() => undefined);
    }
  } catch {
    // Ignore autoplay restrictions or unsupported Web Audio environments
  }
}

export function playTimerChime(): void {
  try {
    const context = getSharedAudioContext();

    if (!context) {
      return;
    }

    if (context.state !== 'running') {
      void Promise.resolve(context.resume()).catch(() => undefined);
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
  } catch {
    // Ignore autoplay restrictions or unsupported Web Audio environments
  }
}
