import { type ReactNode, type RefObject, useLayoutEffect, useRef } from 'react';
import * as Dialog from '@radix-ui/react-dialog';
import { X } from 'lucide-react';

export interface BottomSheetProps {
  readonly open: boolean;
  readonly onOpenChange: (open: boolean) => void;
  readonly title: string;
  readonly description?: string;
  readonly headerRight?: ReactNode;
  readonly hideHeader?: boolean;
  readonly returnFocusRef?: RefObject<HTMLElement | null>;
  readonly closeButtonRef?: RefObject<HTMLButtonElement | null>;
  readonly onEscapeKeyDown?: Dialog.DialogContentProps['onEscapeKeyDown'];
  readonly onCloseAutoFocus?: Dialog.DialogContentProps['onCloseAutoFocus'];
  readonly children: ReactNode;
}

export function BottomSheet({
  open,
  onOpenChange,
  title,
  description,
  headerRight,
  hideHeader,
  returnFocusRef,
  closeButtonRef,
  onEscapeKeyDown,
  onCloseAutoFocus,
  children,
}: BottomSheetProps) {
  const capturedOpenerRef = useRef<HTMLElement | null>(null);
  const resolvedHideHeader = hideHeader ?? false;
  const trimmedDescription = description?.trim() ?? '';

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

  return (
    <Dialog.Root open={open} onOpenChange={onOpenChange}>
      <Dialog.Portal>
        <Dialog.Overlay className="bg-ink-primary/40 fixed inset-0 z-50 backdrop-blur-[2px]" />
        <Dialog.Content
          onEscapeKeyDown={onEscapeKeyDown}
          onCloseAutoFocus={(event) => {
            const captured = capturedOpenerRef.current;
            capturedOpenerRef.current = null;

            onCloseAutoFocus?.(event);

            if (event.defaultPrevented) {
              return;
            }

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
          className="safe-bottom border-border-subtle bg-surface-card text-ink-primary fixed inset-x-0 bottom-0 z-50 mx-auto flex max-h-[88dvh] w-full max-w-[520px] flex-col rounded-t-3xl border-t shadow-2xl focus:outline-none"
        >
          <div className="flex justify-center pt-3 pb-1">
            <span
              aria-hidden="true"
              className="bg-border-subtle h-1.5 w-10 rounded-full"
            />
          </div>

          {resolvedHideHeader ? (
            <>
              <Dialog.Title className="sr-only">{title}</Dialog.Title>
              {trimmedDescription.length > 0 ? (
                <Dialog.Description className="sr-only">
                  {trimmedDescription}
                </Dialog.Description>
              ) : null}
            </>
          ) : (
            <div className="border-border-subtle flex items-center justify-between gap-3 border-b px-4 pt-1 pb-3">
              <div className="flex min-w-0 flex-col gap-1">
                <div className="flex flex-wrap items-center gap-2">
                  <Dialog.Title className="text-ink-primary text-base font-bold tracking-tight">
                    {title}
                  </Dialog.Title>
                  {headerRight}
                </div>
                {trimmedDescription.length > 0 ? (
                  <Dialog.Description className="text-ink-secondary text-xs leading-relaxed">
                    {trimmedDescription}
                  </Dialog.Description>
                ) : null}
              </div>

              <Dialog.Close asChild>
                <button
                  ref={closeButtonRef}
                  type="button"
                  aria-label="閉じる"
                  className="transition-fast bg-surface-subtle text-ink-primary hover:bg-border-subtle/60 focus-visible:outline-primary inline-flex min-h-[44px] min-w-[44px] shrink-0 items-center justify-center rounded-full focus-visible:outline-2 focus-visible:outline-offset-2"
                >
                  <X className="h-5 w-5" aria-hidden="true" />
                </button>
              </Dialog.Close>
            </div>
          )}

          <div className="flex-1 overflow-y-auto px-4 pt-3 pb-5">
            {children}
          </div>
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}
