import { useEffect, useMemo, useRef, useState } from 'react';
import { Link, NavLink, Outlet, useLocation, useNavigate } from 'react-router';
import * as Dialog from '@radix-ui/react-dialog';
import {
  LayoutGrid,
  Moon,
  Share2,
  SlidersHorizontal,
  Sun,
  Trophy,
  Users,
  X,
} from 'lucide-react';
import appIconUrl from '@/assets/icon.svg';
import { getEffectiveCourts } from '@/domain';
import { cn } from '@/shared/lib/cn';
import { playTimerChime } from '@/shared/lib/timerAudio';
import { ErrorBoundary } from '@/shared/ui/ErrorBoundary';
import { ShareSessionDialog } from '@/shared/ui/ShareSessionDialog';
import {
  decodeSessionShare,
  getTranslations,
  hasActiveSessionData,
  useSessionStore,
} from '@/state';

type ShareBannerStatus = 'imported' | 'invalid' | 'restored' | null;

type NavigatorWithWakeLock = Navigator & {
  readonly wakeLock?: WakeLock;
};

const NAV_ITEMS = [
  { to: '/match', key: 'matches', icon: LayoutGrid },
  { to: '/players', key: 'players', icon: Users },
  { to: '/history', key: 'history', icon: Trophy },
  { to: '/settings', key: 'setup', icon: SlidersHorizontal },
] as const;

function resolveShareTargetPathname(pathname: string): string {
  const isKnownRoute = NAV_ITEMS.some(
    ({ to }) => pathname === to || pathname.startsWith(`${to}/`),
  );

  return isKnownRoute ? pathname : '/settings';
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
  const locale = useSessionStore((state) => state.locale);
  const themeMode = useSessionStore((state) => state.themeMode);
  const players = useSessionStore((state) => state.players);
  const config = useSessionStore((state) => state.config);
  const timerRunning = useSessionStore((state) => state.timerRunning);
  const previousSessionBackup = useSessionStore(
    (state) => state.previousSessionBackup,
  );
  const setLocale = useSessionStore((state) => state.setLocale);
  const setThemeMode = useSessionStore((state) => state.setThemeMode);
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

  const [shareDialogOpen, setShareDialogOpen] = useState(false);
  const handledShareTokenRef = useRef<string | null>(null);
  const confirmingShareTokenRef = useRef<string | null>(null);
  const shareBannerStatus = getShareBannerStatus(location.state);
  const pendingShareToken = getPendingShareToken(location.state);

  const t = getTranslations(locale);

  const activeCount = useMemo(
    () => players.filter((player) => player.active).length,
    [players],
  );

  const effectiveCourts = useMemo(
    () => getEffectiveCourts(config.courtIds, activeCount, config.mode),
    [config.courtIds, activeCount, config.mode],
  );

  useEffect(() => {
    if (typeof document === 'undefined') {
      return;
    }

    const isDark = themeMode === 'dark';
    document.documentElement.classList.toggle('dark', isDark);
    document.documentElement.lang = locale;

    let themeMeta = document.querySelector('meta[name="theme-color"]');

    if (!themeMeta) {
      themeMeta = document.createElement('meta');
      themeMeta.setAttribute('name', 'theme-color');
      document.head.appendChild(themeMeta);
    }

    themeMeta.setAttribute('content', isDark ? '#081020' : '#00113a');
  }, [themeMode, locale]);

  // Keep timer reconciliation and Wake Lock at the shell level so route
  // navigation does not interrupt active countdowns.
  useEffect(() => {
    if (!timerRunning) {
      return;
    }

    const reconcileTimer = (): void => {
      const prevRemaining = useSessionStore.getState().timerRemainingSeconds;
      useSessionStore.getState().tickTimer(Date.now());
      const nextRemaining = useSessionStore.getState().timerRemainingSeconds;

      if (prevRemaining > 0 && nextRemaining === 0) {
        triggerTimeUpFeedback();
      }
    };

    const intervalId = window.setInterval(reconcileTimer, 1000);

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

    const acquireWakeLock = async (): Promise<void> => {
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
        acquired.addEventListener('release', onSentinelRelease);
      } catch {
        // Ignore unsupported or rejected screen wake lock requests
      } finally {
        acquiring = false;
      }
    };

    const handleVisibilityChange = (): void => {
      if (typeof document === 'undefined') {
        return;
      }

      if (document.visibilityState === 'visible') {
        if (useSessionStore.getState().timerRunning) {
          reconcileTimer();
        }

        if (
          useSessionStore.getState().timerRunning &&
          (!sentinel || sentinel.released) &&
          !cancelled
        ) {
          void acquireWakeLock();
        }

        return;
      }

      if (document.visibilityState === 'hidden') {
        useSessionStore.getState().syncTimerToStorage();
      }
    };

    const handlePageHide = (): void => {
      useSessionStore.getState().syncTimerToStorage();
    };

    void acquireWakeLock();

    if (typeof document !== 'undefined') {
      document.addEventListener('visibilitychange', handleVisibilityChange);
    }

    if (typeof window !== 'undefined') {
      window.addEventListener('pagehide', handlePageHide);
    }

    return () => {
      window.clearInterval(intervalId);
      cancelled = true;

      if (typeof document !== 'undefined') {
        document.removeEventListener(
          'visibilitychange',
          handleVisibilityChange,
        );
      }

      if (typeof window !== 'undefined') {
        window.removeEventListener('pagehide', handlePageHide);
      }

      detachSentinel();
    };
  }, [timerRunning]);

  useEffect(() => {
    if (pendingShareToken === null) {
      confirmingShareTokenRef.current = null;
    }
  }, [pendingShareToken]);

  // Guard against double-importing the same ?share= token under React
  // StrictMode before URL replacement commits.
  useEffect(() => {
    const params = new URLSearchParams(location.search);

    if (!params.has('share')) {
      handledShareTokenRef.current = null;

      return;
    }

    const rawShare = params.get('share') ?? '';

    if (handledShareTokenRef.current === rawShare) {
      return;
    }

    handledShareTokenRef.current = rawShare;

    const decoded = decodeSessionShare(rawShare);

    params.delete('share');
    const remainingSearch = params.toString();
    const targetPathname = resolveShareTargetPathname(location.pathname);
    const nextUrl = remainingSearch
      ? `${targetPathname}?${remainingSearch}`
      : targetPathname;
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

    void navigate(`${location.pathname}${location.search}`, {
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

    void navigate(`${location.pathname}${location.search}`, {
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

    void navigate(`${location.pathname}${location.search}`, {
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

    void navigate(`${location.pathname}${location.search}`, {
      replace: true,
      state: nextState,
    });
  };

  return (
    <div className="bg-surface text-ink-primary dark:bg-dark-bg dark:text-dark-ink flex min-h-dvh flex-col">
      <header className="safe-top safe-x border-border-subtle bg-surface/95 dark:border-dark-border dark:bg-dark-bg/95 sticky top-0 z-30 border-b backdrop-blur-sm">
        <div className="mx-auto flex min-h-[56px] w-full max-w-2xl items-center justify-between gap-2 px-3 py-1.5 sm:px-4">
          <div className="flex min-w-0 items-center gap-2">
            <Link
              to="/match"
              className="transition-fast focus-visible:outline-primary dark:focus-visible:outline-secondary inline-flex min-h-[44px] shrink-0 items-center gap-2 rounded-xl pr-1 focus-visible:outline-2 focus-visible:outline-offset-2"
            >
              <img
                src={appIconUrl}
                alt=""
                aria-hidden="true"
                className="h-8 w-8 shrink-0 rounded-lg"
              />
              <span className="text-ink-primary dark:text-dark-ink text-xs font-extrabold tracking-tight whitespace-nowrap sm:text-sm">
                RALLY DRAW
              </span>
            </Link>

            <span
              data-testid="header-active-summary"
              className="border-border-subtle bg-surface-subtle text-ink-primary dark:border-dark-border dark:bg-dark-card dark:text-secondary inline-flex max-w-[116px] shrink-0 items-center truncate rounded-full border px-2.5 py-1 text-[11px] font-semibold whitespace-nowrap tabular-nums sm:max-w-none sm:text-xs"
            >
              {t.header.formatActiveSummary(
                activeCount,
                effectiveCourts.length,
              )}
            </span>
          </div>

          <div className="flex shrink-0 items-center gap-1.5">
            <button
              type="button"
              onClick={() => setShareDialogOpen(true)}
              aria-label={t.header.shareSession}
              title={t.header.shareSession}
              className="transition-fast border-border-subtle bg-surface-card text-ink-primary hover:bg-surface-subtle focus-visible:outline-primary dark:border-dark-border dark:bg-dark-card dark:text-dark-ink dark:hover:bg-dark-surface-elevated dark:focus-visible:outline-secondary inline-flex min-h-[44px] min-w-[44px] items-center justify-center rounded-full border focus-visible:outline-2 focus-visible:outline-offset-2"
            >
              <Share2 className="h-4 w-4" aria-hidden="true" />
            </button>

            <button
              type="button"
              onClick={() =>
                setThemeMode(themeMode === 'dark' ? 'light' : 'dark')
              }
              aria-label={t.header.toggleTheme}
              aria-pressed={themeMode === 'dark'}
              title={
                themeMode === 'dark' ? t.header.lightMode : t.header.darkMode
              }
              className="transition-fast border-border-subtle bg-surface-card text-ink-primary hover:bg-surface-subtle focus-visible:outline-primary dark:border-dark-border dark:bg-dark-card dark:text-secondary dark:hover:bg-dark-surface-elevated dark:focus-visible:outline-secondary inline-flex min-h-[44px] min-w-[44px] items-center justify-center rounded-full border focus-visible:outline-2 focus-visible:outline-offset-2"
            >
              {themeMode === 'dark' ? (
                <Sun className="h-4 w-4" aria-hidden="true" />
              ) : (
                <Moon className="h-4 w-4" aria-hidden="true" />
              )}
            </button>

            <button
              type="button"
              onClick={() => setLocale(locale === 'ja' ? 'en' : 'ja')}
              aria-label={t.header.toggleLocale}
              title={t.header.toggleLocale}
              className="transition-fast border-border-subtle bg-surface-card text-ink-primary hover:bg-surface-subtle focus-visible:outline-primary dark:border-dark-border dark:bg-dark-card dark:text-dark-ink dark:hover:bg-dark-surface-elevated dark:focus-visible:outline-secondary inline-flex min-h-[44px] min-w-[44px] items-center justify-center gap-0.5 rounded-full border px-2.5 font-mono text-xs font-bold tabular-nums focus-visible:outline-2 focus-visible:outline-offset-2"
            >
              <span
                className={
                  locale === 'ja'
                    ? 'text-ink-primary dark:text-secondary'
                    : 'text-ink-secondary dark:text-dark-ink-muted'
                }
              >
                JP
              </span>
              <span
                aria-hidden="true"
                className="text-border-subtle dark:text-ink-secondary"
              >
                /
              </span>
              <span
                className={
                  locale === 'en'
                    ? 'text-ink-primary dark:text-secondary'
                    : 'text-ink-secondary dark:text-dark-ink-muted'
                }
              >
                EN
              </span>
            </button>
          </div>
        </div>
      </header>

      <div className="safe-x flex flex-1 flex-col">
        <main className="mx-auto w-full max-w-2xl flex-1 px-4 pt-4 pb-[calc(5.5rem+env(safe-area-inset-bottom))]">
          {shareBannerStatus !== null ? (
            <div
              role={shareBannerStatus === 'invalid' ? 'alert' : 'status'}
              className={cn(
                'mb-4 flex items-center justify-between gap-3 rounded-xl px-4 py-2.5 text-sm font-semibold text-white shadow-xs',
                shareBannerStatus === 'invalid' ? 'bg-danger' : 'bg-success',
              )}
            >
              <span>
                {shareBannerStatus === 'imported'
                  ? t.share.importedBanner
                  : shareBannerStatus === 'restored'
                    ? t.share.restoredBanner
                    : t.share.invalidShareBanner}
              </span>
              <div className="flex shrink-0 items-center gap-1.5">
                {shareBannerStatus === 'imported' &&
                previousSessionBackup !== null ? (
                  <button
                    type="button"
                    onClick={handleUndoImport}
                    className="transition-fast inline-flex min-h-[44px] shrink-0 items-center justify-center rounded-lg border border-white/30 bg-white/15 px-3 py-1.5 text-xs font-bold text-white hover:bg-white/25 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-white"
                  >
                    {t.share.undoImportCta}
                  </button>
                ) : null}
                <button
                  type="button"
                  onClick={handleDismissShareBanner}
                  aria-label={t.share.dismiss}
                  className="transition-fast inline-flex min-h-[44px] min-w-[44px] shrink-0 items-center justify-center rounded-lg text-white hover:bg-white/15 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-white"
                >
                  <X className="h-4 w-4" aria-hidden="true" />
                </button>
              </div>
            </div>
          ) : null}

          <ErrorBoundary inline key={location.pathname}>
            <Outlet />
          </ErrorBoundary>
        </main>
      </div>

      <nav
        aria-label={t.nav.ariaLabel}
        className="safe-bottom safe-x border-border-subtle bg-surface-card/95 dark:border-dark-border dark:bg-dark-card/95 fixed inset-x-0 bottom-0 z-40 border-t backdrop-blur-sm"
      >
        <div className="mx-auto grid max-w-2xl grid-cols-4 gap-1 px-2 py-1.5">
          {NAV_ITEMS.map(({ to, key, icon: Icon }) => {
            const label = t.nav[key];

            return (
              <NavLink
                key={to}
                to={to}
                className={({ isActive }) =>
                  cn(
                    'transition-fast focus-visible:outline-primary dark:focus-visible:outline-secondary flex min-h-[56px] flex-col items-center justify-center gap-1 rounded-xl px-2 py-1.5 text-[11px] leading-tight font-semibold focus-visible:outline-2 focus-visible:outline-offset-2',
                    isActive
                      ? 'bg-primary text-secondary dark:bg-secondary dark:text-primary shadow-xs'
                      : 'text-ink-secondary hover:bg-surface-subtle hover:text-ink-primary dark:text-dark-ink-muted dark:hover:bg-dark-surface-elevated dark:hover:text-dark-ink',
                  )
                }
              >
                <Icon className="h-5 w-5 shrink-0" aria-hidden="true" />
                <span className="truncate">{label}</span>
              </NavLink>
            );
          })}
        </div>
      </nav>

      <ShareSessionDialog
        open={shareDialogOpen}
        onOpenChange={setShareDialogOpen}
      />

      <Dialog.Root
        open={pendingShareToken !== null}
        onOpenChange={(open) => {
          if (!open) {
            handleDismissPendingImport();
          }
        }}
      >
        <Dialog.Portal>
          <Dialog.Overlay className="bg-primary/60 dark:bg-dark-bg/80 fixed inset-0 z-50 backdrop-blur-xs" />
          <Dialog.Content className="border-border-subtle bg-surface-card text-ink-primary dark:border-dark-border dark:bg-dark-card dark:text-dark-ink fixed top-1/2 left-1/2 z-50 max-h-[calc(100dvh-2rem)] w-[calc(100%-2rem)] max-w-md -translate-x-1/2 -translate-y-1/2 overflow-y-auto rounded-2xl border p-5 shadow-xl focus:outline-none">
            <div className="flex items-start justify-between gap-3">
              <Dialog.Title className="text-ink-primary dark:text-dark-ink text-lg font-bold tracking-tight">
                {t.share.confirmImportTitle}
              </Dialog.Title>
              <Dialog.Close asChild>
                <button
                  type="button"
                  aria-label={t.share.closeButton}
                  className="transition-fast border-border-subtle bg-surface-subtle text-ink-primary hover:bg-border-subtle/50 focus-visible:outline-primary dark:border-dark-border dark:bg-dark-surface-elevated dark:text-dark-ink dark:hover:bg-dark-border dark:focus-visible:outline-secondary inline-flex min-h-[44px] min-w-[44px] shrink-0 items-center justify-center rounded-xl border focus-visible:outline-2 focus-visible:outline-offset-2"
                >
                  <X className="h-5 w-5" aria-hidden="true" />
                </button>
              </Dialog.Close>
            </div>

            <Dialog.Description className="text-ink-secondary dark:text-dark-ink-muted mt-3 text-sm leading-relaxed">
              {t.share.confirmImportDescription}
            </Dialog.Description>

            <div className="mt-5 flex flex-col gap-2.5 sm:flex-row sm:justify-end">
              <Dialog.Close asChild>
                <button
                  type="button"
                  className="transition-fast border-border-subtle bg-surface-subtle text-ink-primary hover:bg-border-subtle/50 focus-visible:outline-primary dark:border-dark-border dark:bg-dark-surface-elevated dark:text-dark-ink dark:hover:bg-dark-border dark:focus-visible:outline-secondary inline-flex min-h-[44px] items-center justify-center rounded-xl border px-4 py-2.5 text-sm font-semibold focus-visible:outline-2 focus-visible:outline-offset-2"
                >
                  {t.share.cancelImportCta}
                </button>
              </Dialog.Close>

              <button
                type="button"
                onClick={handleConfirmImport}
                className="transition-fast bg-primary text-secondary focus-visible:outline-primary dark:bg-secondary dark:text-dark-bg dark:focus-visible:outline-secondary inline-flex min-h-[44px] items-center justify-center rounded-xl px-4 py-2.5 text-sm font-bold hover:opacity-95 focus-visible:outline-2 focus-visible:outline-offset-2"
              >
                {t.share.confirmImportCta}
              </button>
            </div>
          </Dialog.Content>
        </Dialog.Portal>
      </Dialog.Root>
    </div>
  );
}
