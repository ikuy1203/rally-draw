import type { Player } from '@/domain';

export interface PreLockTailStash {
  readonly expectedPlayerIds: readonly string[];
  readonly tail: readonly Player[];
}

export interface PreLockTailStashController {
  readonly get: () => PreLockTailStash | null;
  readonly set: (next: PreLockTailStash | null) => void;
  readonly clear: () => void;
}

export interface PersistWriteGate {
  readonly isSuppressed: () => boolean;
  readonly runWithSuppression: (suppress: boolean, fn: () => void) => void;
}

export interface SessionStoreRuntime {
  readonly preLockTailStash: PreLockTailStashController;
  readonly persistWriteGate: PersistWriteGate;
}

/**
 * Encapsulates transient per-store runtime state so action slices and persist
 * storage do not share ambient module-level mutable flags.
 */
export function createSessionStoreRuntime(): SessionStoreRuntime {
  // Preserves custom names and tiers when shrinking and re-expanding the
  // player-count stepper before any round is locked.
  let stash: PreLockTailStash | null = null;

  // Suppresses per-second localStorage writes during active countdown ticks;
  // flushed on pause, zero, or page hide.
  let suppressPersist = false;

  return {
    preLockTailStash: {
      get: () => stash,
      set: (next) => {
        stash = next;
      },
      clear: () => {
        stash = null;
      },
    },
    persistWriteGate: {
      isSuppressed: () => suppressPersist,
      runWithSuppression: (suppress, fn) => {
        const previous = suppressPersist;

        try {
          suppressPersist = suppress;
          fn();
        } finally {
          suppressPersist = previous;
        }
      },
    },
  };
}
