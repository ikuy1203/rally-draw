import {
  Component,
  type ReactNode,
  type RefObject,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
} from 'react';
import * as Dialog from '@radix-ui/react-dialog';
import { Check, Copy, QrCode, X } from 'lucide-react';
import { QRCodeSVG } from 'qrcode.react';
import type { Player, Round, SessionConfig } from '@/domain';
import { normalizeAppBasePath } from '@/shared/lib/basePath';
import {
  COPY,
  encodeSessionShare,
  extractScoresFromRounds,
  type SharedPlayerSnapshot,
  useSessionStore,
} from '@/state';

export interface ShareSessionDialogProps {
  readonly open: boolean;
  readonly onOpenChange: (open: boolean) => void;
  readonly returnFocusRef?: RefObject<HTMLElement | null>;
}

type CopyStatus = 'idle' | 'copied' | 'failed';

const MAX_QR_LEVEL_M_BYTES = 2200;
const MAX_QR_BYTES = 2850;

interface QrErrorBoundaryProps {
  readonly children: ReactNode;
  readonly fallback: ReactNode;
}

interface QrErrorBoundaryState {
  readonly hasError: boolean;
}

class QrErrorBoundary extends Component<
  QrErrorBoundaryProps,
  QrErrorBoundaryState
> {
  public constructor(props: QrErrorBoundaryProps) {
    super(props);
    this.state = {
      hasError: false,
    };
  }

  public static getDerivedStateFromError(): QrErrorBoundaryState {
    return {
      hasError: true,
    };
  }

  public override componentDidCatch(): void {
    // Degrade gracefully inside the share dialog without crashing the app
  }

  public override render(): ReactNode {
    if (this.state.hasError) {
      return this.props.fallback;
    }

    return this.props.children;
  }
}

interface BuildShareUrlParams {
  readonly open: boolean;
  readonly config: SessionConfig;
  readonly players: readonly Player[];
  readonly currentRoundIndex: number;
  readonly rounds: readonly Round[];
}

function buildShareUrl({
  open,
  config,
  players,
  currentRoundIndex,
  rounds,
}: BuildShareUrlParams): string {
  if (!open) {
    return '';
  }

  const snapshotPlayers: SharedPlayerSnapshot[] = players.map((player) => {
    const compact: {
      id: string;
      number: number;
      name: string;
      tier?: SharedPlayerSnapshot['tier'];
      active: boolean;
      joinedAtRound?: number;
      gamesOffset?: number;
    } = {
      id: player.id,
      number: player.number,
      name: player.name,
      active: player.active,
    };

    if (player.tier !== undefined) {
      compact.tier = player.tier;
    }

    if (player.joinedAtRound !== undefined) {
      compact.joinedAtRound = player.joinedAtRound;
    }

    if (player.gamesOffset !== undefined) {
      compact.gamesOffset = player.gamesOffset;
    }

    return compact;
  });

  try {
    const encoded = encodeSessionShare({
      config,
      players: snapshotPlayers,
      currentRoundIndex,
      rounds,
      scores: extractScoresFromRounds(rounds),
    });
    const origin = typeof window !== 'undefined' ? window.location.origin : '';
    const basePath = normalizeAppBasePath();

    return `${origin}${basePath}/match?share=${encoded}`;
  } catch {
    return '';
  }
}

async function writeClipboardText(text: string): Promise<boolean> {
  if (
    typeof navigator === 'undefined' ||
    !navigator.clipboard ||
    typeof navigator.clipboard.writeText !== 'function'
  ) {
    return false;
  }

  try {
    await navigator.clipboard.writeText(text);

    return true;
  } catch {
    return false;
  }
}

export function ShareSessionDialog({
  open,
  onOpenChange,
  returnFocusRef,
}: ShareSessionDialogProps) {
  const config = useSessionStore((state) => state.config);
  const players = useSessionStore((state) => state.players);
  const rounds = useSessionStore((state) => state.rounds);
  const currentRoundIndex = useSessionStore((state) => state.currentRoundIndex);

  const [copyStatus, setCopyStatus] = useState<CopyStatus>('idle');
  const feedbackTimerRef = useRef<number | null>(null);
  const capturedOpenerRef = useRef<HTMLElement | null>(null);

  useLayoutEffect(() => {
    if (!open) {
      return;
    }

    const active = document.activeElement;

    if (
      active instanceof HTMLElement &&
      active !== document.body &&
      active.closest('[role="dialog"]') === null
    ) {
      capturedOpenerRef.current = active;
    } else {
      capturedOpenerRef.current = null;
    }
  }, [open]);

  useEffect(() => {
    return () => {
      if (feedbackTimerRef.current !== null) {
        window.clearTimeout(feedbackTimerRef.current);
        feedbackTimerRef.current = null;
      }
    };
  }, []);

  const handleOpenChange = (nextOpen: boolean): void => {
    if (!nextOpen) {
      if (feedbackTimerRef.current !== null) {
        window.clearTimeout(feedbackTimerRef.current);
        feedbackTimerRef.current = null;
      }

      setCopyStatus('idle');
    }

    onOpenChange(nextOpen);
  };

  const shareUrl = buildShareUrl({
    open,
    config,
    players,
    currentRoundIndex,
    rounds,
  });

  const shareUrlByteLength = shareUrl
    ? new TextEncoder().encode(shareUrl).length
    : 0;

  const scheduleFeedbackReset = (): void => {
    if (feedbackTimerRef.current !== null) {
      window.clearTimeout(feedbackTimerRef.current);
    }

    feedbackTimerRef.current = window.setTimeout(() => {
      setCopyStatus('idle');
      feedbackTimerRef.current = null;
    }, 3000);
  };

  const handleCopyUrl = async (): Promise<void> => {
    if (!shareUrl) {
      setCopyStatus('failed');
      scheduleFeedbackReset();

      return;
    }

    const copied = await writeClipboardText(shareUrl);

    setCopyStatus(copied ? 'copied' : 'failed');
    scheduleFeedbackReset();
  };

  const qrTooLongNotice = (
    <div className="text-ink-secondary flex h-[192px] w-[192px] items-center justify-center p-2 text-center text-xs font-medium">
      {COPY.share.qrTooLongNotice}
    </div>
  );

  const qrLevel = shareUrlByteLength <= MAX_QR_LEVEL_M_BYTES ? 'M' : 'L';

  return (
    <Dialog.Root open={open} onOpenChange={handleOpenChange}>
      <Dialog.Portal>
        <Dialog.Overlay className="bg-ink-primary/40 fixed inset-0 z-50 backdrop-blur-[2px]" />
        <Dialog.Content
          onCloseAutoFocus={(event) => {
            const captured = capturedOpenerRef.current;
            capturedOpenerRef.current = null;
            event.preventDefault();

            if (document.querySelector('[role="dialog"]') !== null) {
              return;
            }

            const fallback = returnFocusRef?.current ?? null;
            const target =
              captured && captured.isConnected ? captured : fallback;

            if (target && target.isConnected) {
              target.focus();
            }
          }}
          className="border-border-subtle bg-surface-card text-ink-primary fixed top-1/2 left-1/2 z-50 max-h-[calc(100dvh-2rem)] w-[calc(100%-2rem)] max-w-md -translate-x-1/2 -translate-y-1/2 overflow-y-auto rounded-2xl border p-5 shadow-2xl focus:outline-none"
        >
          <div className="flex items-start justify-between gap-3">
            <div className="flex items-center gap-2.5">
              <span
                aria-hidden="true"
                className="bg-primary-subtle text-primary inline-flex h-10 w-10 shrink-0 items-center justify-center rounded-xl"
              >
                <QrCode className="h-5 w-5" />
              </span>
              <div>
                <Dialog.Title className="text-ink-primary text-lg font-bold tracking-tight">
                  {COPY.share.modalTitle}
                </Dialog.Title>
              </div>
            </div>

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
            {COPY.share.modalDescription}
          </Dialog.Description>

          <div className="mt-5 flex justify-center">
            <div className="border-border-subtle inline-flex rounded-2xl border bg-white p-4 shadow-xs">
              {!shareUrl ? (
                <div className="text-ink-secondary flex h-[192px] w-[192px] items-center justify-center p-2 text-center text-xs font-medium">
                  {COPY.share.encodeFailedNotice}
                </div>
              ) : shareUrlByteLength > MAX_QR_BYTES ? (
                qrTooLongNotice
              ) : (
                <QrErrorBoundary key={shareUrl} fallback={qrTooLongNotice}>
                  <QRCodeSVG
                    value={shareUrl}
                    size={192}
                    level={qrLevel}
                    marginSize={1}
                    bgColor="#ffffff"
                    fgColor="#0f5132"
                    title={COPY.share.modalTitle}
                  />
                </QrErrorBoundary>
              )}
            </div>
          </div>

          <div className="mt-4">
            <input
              type="text"
              readOnly
              value={shareUrl}
              aria-label={COPY.share.modalTitle}
              onFocus={(event) => event.currentTarget.select()}
              className="border-border-subtle bg-surface text-ink-primary focus:border-primary min-h-[44px] w-full rounded-xl border px-3 py-2.5 font-mono text-base select-all focus:outline-none sm:text-xs"
            />
          </div>

          {copyStatus !== 'idle' ? (
            <div
              role="status"
              aria-live="polite"
              className={
                copyStatus === 'copied'
                  ? 'bg-success mt-3 flex items-center gap-2 rounded-xl px-3 py-2 text-xs font-semibold text-white'
                  : 'bg-danger mt-3 flex items-center gap-2 rounded-xl px-3 py-2 text-xs font-semibold text-white'
              }
            >
              {copyStatus === 'copied' ? (
                <>
                  <Check className="h-4 w-4 shrink-0" aria-hidden="true" />
                  <span>{COPY.share.copiedToast}</span>
                </>
              ) : (
                <span>{COPY.share.copyFailedToast}</span>
              )}
            </div>
          ) : null}

          <div className="mt-5 flex flex-col gap-2.5 sm:flex-row">
            <button
              type="button"
              onClick={() => {
                void handleCopyUrl();
              }}
              className="transition-fast bg-primary text-surface-card focus-visible:outline-primary inline-flex min-h-[44px] flex-1 items-center justify-center gap-2 rounded-xl px-4 py-2.5 text-sm font-bold hover:opacity-95 focus-visible:outline-2 focus-visible:outline-offset-2"
            >
              <Copy className="h-4 w-4" aria-hidden="true" />
              <span>{COPY.share.copyUrlButton}</span>
            </button>

            <Dialog.Close asChild>
              <button
                type="button"
                className="transition-fast border-border-subtle bg-surface-subtle text-ink-primary hover:bg-border-subtle/50 focus-visible:outline-primary inline-flex min-h-[44px] items-center justify-center rounded-xl border px-4 py-2.5 text-sm font-semibold focus-visible:outline-2 focus-visible:outline-offset-2"
              >
                {COPY.share.closeButton}
              </button>
            </Dialog.Close>
          </div>
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}
