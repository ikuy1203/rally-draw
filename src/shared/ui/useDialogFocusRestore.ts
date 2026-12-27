import { type RefObject, useLayoutEffect, useRef } from 'react';
import type * as Dialog from '@radix-ui/react-dialog';

export interface UseDialogFocusRestoreOptions {
  readonly open: boolean;
  readonly returnFocusRef?: RefObject<HTMLElement | null>;
  readonly onCloseAutoFocus?: Dialog.DialogContentProps['onCloseAutoFocus'];
  /**
   * When true, captures openers inside an existing dialog and restores focus
   * even if another dialog remains mounted (for nested modals such as ScoreEntryModal).
   */
  readonly allowNestedDialog?: boolean;
}

export function useDialogFocusRestore({
  open,
  returnFocusRef,
  onCloseAutoFocus,
  allowNestedDialog,
}: UseDialogFocusRestoreOptions): NonNullable<
  Dialog.DialogContentProps['onCloseAutoFocus']
> {
  const capturedOpenerRef = useRef<HTMLElement | null>(null);
  const resolvedAllowNestedDialog = allowNestedDialog ?? false;

  useLayoutEffect(() => {
    if (!open) {
      return;
    }

    const active = document.activeElement;

    if (
      active instanceof HTMLElement &&
      active !== document.body &&
      (resolvedAllowNestedDialog || active.closest('[role="dialog"]') === null)
    ) {
      capturedOpenerRef.current = active;
    } else {
      capturedOpenerRef.current = null;
    }
  }, [open, resolvedAllowNestedDialog]);

  return (event) => {
    const captured = capturedOpenerRef.current;
    capturedOpenerRef.current = null;

    onCloseAutoFocus?.(event);

    if (event.defaultPrevented) {
      return;
    }

    event.preventDefault();

    if (
      !resolvedAllowNestedDialog &&
      document.querySelector('[role="dialog"]') !== null
    ) {
      return;
    }

    const fallback = returnFocusRef?.current ?? null;
    const target = captured && captured.isConnected ? captured : fallback;

    if (target && target.isConnected) {
      target.focus();
    }
  };
}
