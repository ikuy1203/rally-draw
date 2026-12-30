import { useEffect, useRef } from 'react';
import { Outlet, useLocation, useNavigate } from 'react-router';
import * as Dialog from '@radix-ui/react-dialog';
import { X } from 'lucide-react';
import { cn } from '@/shared/lib/cn';
import { extractShareFromLocation } from '@/shared/lib/shareUrl';
import { playTimerChime } from '@/shared/lib/timerAudio';
import { ErrorBoundary } from '@/shared/ui/ErrorBoundary';
import {
  COPY,
  decodeSessionShare,
  hasActiveSessionData,
  useSessionStore,
} from '@/state';

type ShareBannerStatus = 'imported' | 'invalid' | 'restored' | null;

type NavigatorWithWakeLock = Navigator & {
  readonly wakeLock?: WakeLock;
};

interface ScreenWakeLockManager {
  readonly acquire: () => Promise<void>;
  readonly reacquireIfNeeded: () => void;
  readonly dispose: () => void;
}

// Kept at module scope: React Compiler bails out on try...finally inside component bodies.
function createScreenWakeLockManager(): ScreenWakeLockManager {
  const controller = new AbortController();
  let cancelled = false;
  let acquiring = false;
  let sentinel: WakeLockSentinel | null = null;
  let releaseHandler: (() => void) | null = null;

  const detachSentinel = (): void => {
    if (sentinel && releaseHandler) {
      sentinel.removeEventListener('release', releaseHandler);
    }

    releaseHandler = null;

    if (sentinel) {
      const toRelease = sentinel;
      sentinel = null;
      void toRelease.release().catch(() => undefined);
    }
  };

  const acquire = async (): Promise<void> => {
    if (acquiring || cancelled) {
      return;
    }

    acquiring = true;

    try {
      const wakeLockApi =
        typeof navigator !== 'undefined'
          ? (navigator as NavigatorWithWakeLock).wakeLock
          : undefined;

      if (!wakeLockApi || typeof wakeLockApi.request !== 'function') {
        return;
      }

      const acquired = await wakeLockApi.request('screen');

      if (cancelled) {
        await acquired.release().catch(() => undefined);

        return;
      }

      if (sentinel && releaseHandler) {
        sentinel.removeEventListener('release', releaseHandler);
      }

      const onSentinelRelease = (): void => {
        if (sentinel === acquired) {
          sentinel.removeEventListener('release', onSentinelRelease);
          sentinel = null;
          releaseHandler = null;
        }
      };

      sentinel = acquired;
      releaseHandler = onSentinelRelease;
      acquired.addEventListener('release', onSentinelRelease, {
        once: true,
        signal: controller.signal,
      });
    } catch {
      // Ignore unsupported or rejected screen wake lock requests
    } finally {
      acquiring = false;
    }
  };

  return {
    acquire,
    reacquireIfNeeded: () => {
      if ((!sentinel || sentinel.released) && !cancelled) {
        void acquire();
      }
    },
    dispose: () => {
      cancelled = true;
      controller.abort();
      detachSentinel();
    },
  };
}

function resolveShareTargetPathname(pathname: string): string {
  return pathname === '/' || pathname === '/match' ? pathname : '/match';
}

function triggerTimeUpFeedback(): void {
  playTimerChime();

  try {
    if (
      typeof navigator !== 'undefined' &&
      typeof navigator.vibrate === 'function'
    ) {
      navigator.vibrate([180, 90, 180]);
    }
  } catch {
    // Ignore unsupported vibration errors
  }
}

function getShareBannerStatus(state: unknown): ShareBannerStatus {
  if (
    typeof state === 'object' &&
    state !== null &&
    'shareBannerStatus' in state
  ) {
    const value = (state as { readonly shareBannerStatus?: unknown })
      .shareBannerStatus;

    if (value === 'imported' || value === 'invalid' || value === 'restored') {
      return value;
    }
  }

  return null;
}

function getLocationStateRecord(state: unknown): Record<string, unknown> {
  return typeof state === 'object' && state !== null
    ? (state as Record<string, unknown>)
    : {};
}

function getPendingShareToken(state: unknown): string | null {
  if (
    typeof state === 'object' &&
    state !== null &&
    'pendingShareToken' in state
  ) {
    const value = state.pendingShareToken;

    if (typeof value === 'string' && value.length > 0) {
      return value;
    }
  }

  return null;
}

export function AppShell() {
  const timerRunning = useSessionStore((state) => state.timerRunning);
  const previousSessionBackup = useSessionStore(
    (state) => state.previousSessionBackup,
  );
  const importSharedSession = useSessionStore(
    (state) => state.importSharedSession,
  );
  const restorePreviousSession = useSessionStore(
    (state) => state.restorePreviousSession,
  );
  const clearSessionBackup = useSessionStore(
    (state) => state.clearSessionBackup,
  );

  const location = useLocation();
  const navigate = useNavigate();

  const handledShareTokenRef = useRef<string | null>(null);
  const confirmingShareTokenRef = useRef<string | null>(null);
  const pendingTimeUpFeedbackRef = useRef(false);
  const shareBannerStatus = getShareBannerStatus(location.state);
  const pendingShareToken = getPendingShareToken(location.state);

  // Keep timer reconciliation and Wake Lock at the shell level so route
  // navigation does not interrupt active countdowns.
  useEffect(() => {
    if (!timerRunning) {
      return;
    }

    pendingTimeUpFeedbackRef.current = false;

    const reconcileTimer = (): void => {
      const prevRemaining = useSessionStore.getState().timerRemainingSeconds;
      useSessionStore.getState().tickTimer(Date.now());
      const nextRemaining = useSessionStore.getState().timerRemainingSeconds;

      if (prevRemaining > 0 && nextRemaining === 0) {
        pendingTimeUpFeedbackRef.current = false;
        triggerTimeUpFeedback();
      }
    };

    const syncRunningTimerOnHide = (): void => {
      const prevState = useSessionStore.getState();

      if (!prevState.timerRunning) {
        return;
      }

      const prevRemaining = prevState.timerRemainingSeconds;
      prevState.syncTimerToStorage();
      const nextState = useSessionStore.getState();

      if (
        prevRemaining > 0 &&
        nextState.timerRemainingSeconds === 0 &&
        !nextState.timerRunning
      ) {
        pendingTimeUpFeedbackRef.current = true;
      }
    };

    const intervalId = window.setInterval(reconcileTimer, 1000);
    const wakeLock = createScreenWakeLockManager();

    const handleVisibilityChange = (): void => {
      if (typeof document === 'undefined') {
        return;
      }

      if (document.visibilityState === 'visible') {
        if (useSessionStore.getState().timerRunning) {
          reconcileTimer();
        }

        if (useSessionStore.getState().timerRunning) {
          wakeLock.reacquireIfNeeded();
        }

        return;
      }

      if (document.visibilityState === 'hidden') {
        syncRunningTimerOnHide();
      }
    };

    const handlePageHide = (): void => {
      syncRunningTimerOnHide();
    };

    void wakeLock.acquire();

    if (typeof document !== 'undefined') {
      document.addEventListener('visibilitychange', handleVisibilityChange);
    }

    if (typeof window !== 'undefined') {
      window.addEventListener('pagehide', handlePageHide);
    }

    return () => {
      window.clearInterval(intervalId);

      if (typeof document !== 'undefined') {
        document.removeEventListener(
          'visibilitychange',
          handleVisibilityChange,
        );
      }

      if (typeof window !== 'undefined') {
        window.removeEventListener('pagehide', handlePageHide);
      }

      wakeLock.dispose();
    };
  }, [timerRunning]);

  // Deliver deferred time-up feedback once the tab becomes visible again if
  // syncTimerToStorage() stopped an already-expired timer on hide/pagehide.
  useEffect(() => {
    const unsubscribeStore = useSessionStore.subscribe(
      (nextState, prevState) => {
        if (!pendingTimeUpFeedbackRef.current) {
          return;
        }

        if (
          nextState.timerRunning ||
          nextState.timerRemainingSeconds !== 0 ||
          (prevState.timerEnabled && !nextState.timerEnabled) ||
          nextState.timerResetSeq !== prevState.timerResetSeq ||
          nextState.config !== prevState.config ||
          nextState.rounds !== prevState.rounds
        ) {
          pendingTimeUpFeedbackRef.current = false;
        }
      },
    );

    const flushPendingTimeUpFeedback = (): void => {
      if (!pendingTimeUpFeedbackRef.current) {
        return;
      }

      pendingTimeUpFeedbackRef.current = false;

      const { timerRemainingSeconds, timerRunning: isRunning } =
        useSessionStore.getState();

      if (timerRemainingSeconds === 0 && !isRunning) {
        triggerTimeUpFeedback();
      }
    };

    const handleVisibilityReturn = (): void => {
      if (
        typeof document !== 'undefined' &&
        document.visibilityState === 'visible'
      ) {
        flushPendingTimeUpFeedback();
      }
    };

    const handlePageShow = (): void => {
      if (
        typeof document === 'undefined' ||
        document.visibilityState === 'visible'
      ) {
        flushPendingTimeUpFeedback();
      }
    };

    if (typeof document !== 'undefined') {
      document.addEventListener('visibilitychange', handleVisibilityReturn);
    }

    if (typeof window !== 'undefined') {
      window.addEventListener('pageshow', handlePageShow);
    }

    return () => {
      pendingTimeUpFeedbackRef.current = false;
      unsubscribeStore();

      if (typeof document !== 'undefined') {
        document.removeEventListener(
          'visibilitychange',
          handleVisibilityReturn,
        );
      }

      if (typeof window !== 'undefined') {
        window.removeEventListener('pageshow', handlePageShow);
      }
    };
  }, []);

  useEffect(() => {
    if (pendingShareToken === null) {
      confirmingShareTokenRef.current = null;
    }
  }, [pendingShareToken]);

  // Guard against double-importing the same #share= token under React
  // StrictMode before URL replacement commits.
  useEffect(() => {
    const { hasShare, rawShare, cleanedHash } = extractShareFromLocation({
      hash: location.hash,
    });

    if (!hasShare) {
      handledShareTokenRef.current = null;

      return;
    }

    if (handledShareTokenRef.current === rawShare) {
      return;
    }

    handledShareTokenRef.current = rawShare;

    const decoded = decodeSessionShare(rawShare);
    const targetPathname = resolveShareTargetPathname(location.pathname);
    const nextUrl = `${targetPathname}${location.search}${cleanedHash}`;
    const baseState = getLocationStateRecord(location.state);

    if (!decoded) {
      void navigate(nextUrl, {
        replace: true,
        state: {
          ...baseState,
          shareBannerStatus: 'invalid' satisfies ShareBannerStatus,
          pendingShareToken: null,
        },
      });

      return;
    }

    if (hasActiveSessionData(useSessionStore.getState())) {
      void navigate(nextUrl, {
        replace: true,
        state: {
          ...baseState,
          shareBannerStatus: null,
          pendingShareToken: rawShare,
        },
      });

      return;
    }

    const nextBannerStatus: ShareBannerStatus = importSharedSession(decoded)
      ? 'imported'
      : 'invalid';

    void navigate(nextUrl, {
      replace: true,
      state: {
        ...baseState,
        shareBannerStatus: nextBannerStatus,
        pendingShareToken: null,
      },
    });
  }, [
    location.pathname,
    location.search,
    location.hash,
    location.state,
    navigate,
    importSharedSession,
  ]);

  const handleDismissPendingImport = (): void => {
    if (
      !pendingShareToken ||
      confirmingShareTokenRef.current === pendingShareToken
    ) {
      return;
    }

    const baseState = getLocationStateRecord(location.state);

    void navigate(`${location.pathname}${location.search}${location.hash}`, {
      replace: true,
      state: {
        ...baseState,
        pendingShareToken: null,
      },
    });
  };

  const handleConfirmImport = (): void => {
    if (
      !pendingShareToken ||
      confirmingShareTokenRef.current === pendingShareToken
    ) {
      return;
    }

    // Block duplicate imports from rapid double-taps before navigation commits.
    confirmingShareTokenRef.current = pendingShareToken;

    const decoded = decodeSessionShare(pendingShareToken);
    const ok = decoded !== null ? importSharedSession(decoded) : false;
    const nextBannerStatus: ShareBannerStatus = ok ? 'imported' : 'invalid';
    const baseState = getLocationStateRecord(location.state);

    void navigate(`${location.pathname}${location.search}${location.hash}`, {
      replace: true,
      state: {
        ...baseState,
        pendingShareToken: null,
        shareBannerStatus: nextBannerStatus,
      },
    });
  };

  const handleUndoImport = (): void => {
    if (!restorePreviousSession()) {
      return;
    }

    const baseState = getLocationStateRecord(location.state);

    void navigate(`${location.pathname}${location.search}${location.hash}`, {
      replace: true,
      state: {
        ...baseState,
        shareBannerStatus: 'restored' satisfies ShareBannerStatus,
      },
    });
  };

  const handleDismissShareBanner = (): void => {
    clearSessionBackup();

    const nextState =
      typeof location.state === 'object' && location.state !== null
        ? {
            ...(location.state as Record<string, unknown>),
            shareBannerStatus: null,
          }
        : null;

    void navigate(`${location.pathname}${location.search}${location.hash}`, {
      replace: true,
      state: nextState,
    });
  };

  return (
    <div className="bg-surface text-ink-primary flex min-h-dvh flex-col">
      {shareBannerStatus !== null ? (
        <div className="mx-auto w-full max-w-[520px] pt-[calc(0.75rem+env(safe-area-inset-top))] pr-[calc(1rem+env(safe-area-inset-right))] pl-[calc(1rem+env(safe-area-inset-left))] md:max-w-[920px]">
          <div
            role={shareBannerStatus === 'invalid' ? 'alert' : 'status'}
            className={cn(
              'flex items-center justify-between gap-3 rounded-xl px-4 py-2.5 text-sm font-semibold text-white shadow-xs',
              shareBannerStatus === 'invalid' ? 'bg-danger' : 'bg-success',
            )}
          >
            <span>
              {shareBannerStatus === 'imported'
                ? COPY.share.importedBanner
                : shareBannerStatus === 'restored'
                  ? COPY.share.restoredBanner
                  : COPY.share.invalidShareBanner}
            </span>
            <div className="flex shrink-0 items-center gap-1.5">
              {shareBannerStatus === 'imported' &&
              previousSessionBackup !== null ? (
                <button
                  type="button"
                  onClick={handleUndoImport}
                  className="transition-fast bg-surface-card text-primary hover:bg-surface-subtle inline-flex min-h-[44px] shrink-0 items-center justify-center rounded-lg px-3 py-1.5 text-xs font-bold focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-white"
                >
                  {COPY.share.undoImportCta}
                </button>
              ) : null}
              <button
                type="button"
                onClick={handleDismissShareBanner}
                aria-label={COPY.share.dismiss}
                className="transition-fast inline-flex min-h-[44px] min-w-[44px] shrink-0 items-center justify-center rounded-lg text-white hover:bg-white/15 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-white"
              >
                <X className="h-4 w-4" aria-hidden="true" />
              </button>
            </div>
          </div>
        </div>
      ) : null}

      <main className="flex flex-1 flex-col">
        <ErrorBoundary inline key={location.pathname}>
          <Outlet />
        </ErrorBoundary>
      </main>

      <Dialog.Root
        open={pendingShareToken !== null}
        onOpenChange={(open) => {
          if (!open) {
            handleDismissPendingImport();
          }
        }}
      >
        <Dialog.Portal>
          <Dialog.Overlay className="bg-ink-primary/40 fixed inset-0 z-50 backdrop-blur-[2px]" />
          <Dialog.Content className="border-border-subtle bg-surface-card text-ink-primary fixed top-1/2 left-1/2 z-50 max-h-[calc(100dvh-2rem)] w-[calc(100%-2rem)] max-w-md -translate-x-1/2 -translate-y-1/2 overflow-y-auto rounded-2xl border p-5 shadow-2xl focus:outline-none">
            <div className="flex items-start justify-between gap-3">
              <Dialog.Title className="text-ink-primary text-lg font-bold tracking-tight">
                {COPY.share.confirmImportTitle}
              </Dialog.Title>
              <Dialog.Close asChild>
                <button
                  type="button"
                  aria-label={COPY.share.closeButton}
                  className="transition-fast border-border-subtle bg-surface-subtle text-ink-primary hover:bg-border-subtle/50 focus-visible:outline-primary inline-flex min-h-[44px] min-w-[44px] shrink-0 items-center justify-center rounded-xl border focus-visible:outline-2 focus-visible:outline-offset-2"
                >
                  <X className="h-5 w-5" aria-hidden="true" />
                </button>
              </Dialog.Close>
            </div>

            <Dialog.Description className="text-ink-secondary mt-3 text-sm leading-relaxed">
              {COPY.share.confirmImportDescription}
            </Dialog.Description>

            <div className="mt-5 flex flex-col gap-2.5 sm:flex-row sm:justify-end">
              <Dialog.Close asChild>
                <button
                  type="button"
                  className="transition-fast border-border-subtle bg-surface-subtle text-ink-primary hover:bg-border-subtle/50 focus-visible:outline-primary inline-flex min-h-[44px] items-center justify-center rounded-xl border px-4 py-2.5 text-sm font-semibold focus-visible:outline-2 focus-visible:outline-offset-2"
                >
                  {COPY.share.cancelImportCta}
                </button>
              </Dialog.Close>

              <button
                type="button"
                onClick={handleConfirmImport}
                className="transition-fast bg-primary text-surface-card focus-visible:outline-primary inline-flex min-h-[44px] items-center justify-center rounded-xl px-4 py-2.5 text-sm font-bold hover:opacity-95 focus-visible:outline-2 focus-visible:outline-offset-2"
              >
                {COPY.share.confirmImportCta}
              </button>
            </div>
          </Dialog.Content>
        </Dialog.Portal>
      </Dialog.Root>
    </div>
  );
}
