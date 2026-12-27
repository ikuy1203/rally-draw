import { useRef, useState } from 'react';
import * as Dialog from '@radix-ui/react-dialog';
import { cleanup, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { useDialogFocusRestore } from '../useDialogFocusRestore';

interface TestDialogHarnessProps {
  readonly allowNestedDialog?: boolean;
  readonly onCloseAutoFocus?: Dialog.DialogContentProps['onCloseAutoFocus'];
  readonly unmountOpenerOnOpen?: boolean;
  readonly openSiblingDialogOnClose?: boolean;
}

function TestDialogHarness({
  allowNestedDialog,
  onCloseAutoFocus,
  unmountOpenerOnOpen = false,
  openSiblingDialogOnClose = false,
}: TestDialogHarnessProps) {
  const [open, setOpen] = useState(false);
  const [siblingOpen, setSiblingOpen] = useState(false);
  const fallbackRef = useRef<HTMLButtonElement | null>(null);
  const handleCloseAutoFocus = useDialogFocusRestore({
    open,
    returnFocusRef: fallbackRef,
    onCloseAutoFocus,
    allowNestedDialog,
  });

  return (
    <div>
      <button ref={fallbackRef} type="button">
        Fallback Trigger
      </button>

      {!unmountOpenerOnOpen || !open ? (
        <button type="button" onClick={() => setOpen(true)}>
          Open Primary
        </button>
      ) : null}

      <Dialog.Root open={open} onOpenChange={setOpen}>
        <Dialog.Portal>
          <Dialog.Content onCloseAutoFocus={handleCloseAutoFocus}>
            <Dialog.Title>Primary Dialog</Dialog.Title>
            <Dialog.Description>Primary Dialog Description</Dialog.Description>
            <button
              type="button"
              onClick={() => {
                if (openSiblingDialogOnClose) {
                  setSiblingOpen(true);
                }

                setOpen(false);
              }}
            >
              Close Primary
            </button>
          </Dialog.Content>
        </Dialog.Portal>
      </Dialog.Root>

      <Dialog.Root open={siblingOpen} onOpenChange={setSiblingOpen}>
        <Dialog.Portal>
          <Dialog.Content>
            <Dialog.Title>Sibling Dialog</Dialog.Title>
            <Dialog.Description>Sibling Dialog Description</Dialog.Description>
            <button type="button" onClick={() => setSiblingOpen(false)}>
              Close Sibling
            </button>
          </Dialog.Content>
        </Dialog.Portal>
      </Dialog.Root>
    </div>
  );
}

function NestedDialogHarness({
  allowNestedDialog,
}: {
  readonly allowNestedDialog: boolean;
}) {
  const [childOpen, setChildOpen] = useState(false);
  const fallbackRef = useRef<HTMLButtonElement | null>(null);
  const handleCloseAutoFocus = useDialogFocusRestore({
    open: childOpen,
    returnFocusRef: fallbackRef,
    allowNestedDialog,
  });

  return (
    <div>
      <button ref={fallbackRef} type="button">
        Outer Fallback
      </button>

      <Dialog.Root open={true} onOpenChange={vi.fn()}>
        <Dialog.Portal>
          <Dialog.Content>
            <Dialog.Title>Parent Dialog</Dialog.Title>
            <Dialog.Description>Parent Dialog Description</Dialog.Description>
            <button type="button" onClick={() => setChildOpen(true)}>
              Open Nested
            </button>

            <Dialog.Root open={childOpen} onOpenChange={setChildOpen}>
              <Dialog.Portal>
                <Dialog.Content onCloseAutoFocus={handleCloseAutoFocus}>
                  <Dialog.Title>Nested Dialog</Dialog.Title>
                  <Dialog.Description>
                    Nested Dialog Description
                  </Dialog.Description>
                  <button type="button" onClick={() => setChildOpen(false)}>
                    Close Nested
                  </button>
                </Dialog.Content>
              </Dialog.Portal>
            </Dialog.Root>
          </Dialog.Content>
        </Dialog.Portal>
      </Dialog.Root>
    </div>
  );
}

describe('useDialogFocusRestore', () => {
  afterEach(() => {
    cleanup();
  });

  it('restores focus to the captured opener button when closing a top-level dialog', async () => {
    const user = userEvent.setup();
    render(<TestDialogHarness />);

    const openBtn = screen.getByRole('button', { name: 'Open Primary' });
    await user.click(openBtn);
    expect(
      screen.getByRole('dialog', { name: 'Primary Dialog' }),
    ).toBeVisible();

    await user.click(screen.getByRole('button', { name: 'Close Primary' }));

    expect(screen.queryByRole('dialog')).toBeNull();
    expect(openBtn).toHaveFocus();
  });

  it('falls back to returnFocusRef when the captured opener disconnects', async () => {
    const user = userEvent.setup();
    render(<TestDialogHarness unmountOpenerOnOpen={true} />);

    const fallbackBtn = screen.getByRole('button', {
      name: 'Fallback Trigger',
    });
    await user.click(screen.getByRole('button', { name: 'Open Primary' }));
    await user.click(screen.getByRole('button', { name: 'Close Primary' }));

    expect(screen.queryByRole('dialog')).toBeNull();
    expect(fallbackBtn).toHaveFocus();
  });

  it('does not steal focus from a sibling dialog when allowNestedDialog is false', async () => {
    const user = userEvent.setup();
    render(<TestDialogHarness openSiblingDialogOnClose={true} />);

    const openBtn = screen.getByRole('button', { name: 'Open Primary' });
    const fallbackBtn = screen.getByRole('button', {
      name: 'Fallback Trigger',
    });
    await user.click(openBtn);
    await user.click(screen.getByRole('button', { name: 'Close Primary' }));

    expect(
      screen.getByRole('dialog', { name: 'Sibling Dialog' }),
    ).toBeVisible();
    expect(openBtn).not.toHaveFocus();
    expect(fallbackBtn).not.toHaveFocus();
  });

  it('restores focus to an opener inside a parent dialog when allowNestedDialog is true', async () => {
    const user = userEvent.setup();
    render(<NestedDialogHarness allowNestedDialog={true} />);

    const nestedTrigger = screen.getByRole('button', { name: 'Open Nested' });
    await user.click(nestedTrigger);
    expect(screen.getByRole('dialog', { name: 'Nested Dialog' })).toBeVisible();

    await user.click(screen.getByRole('button', { name: 'Close Nested' }));

    expect(screen.queryByRole('dialog', { name: 'Nested Dialog' })).toBeNull();
    expect(nestedTrigger).toHaveFocus();
  });

  it('does not capture or steal focus when allowNestedDialog is false inside an open parent dialog', async () => {
    const user = userEvent.setup();
    render(<NestedDialogHarness allowNestedDialog={false} />);

    const outerFallback = screen.getByRole('button', {
      name: 'Outer Fallback',
      hidden: true,
    });
    const nestedTrigger = screen.getByRole('button', { name: 'Open Nested' });
    await user.click(nestedTrigger);
    expect(screen.getByRole('dialog', { name: 'Nested Dialog' })).toBeVisible();

    await user.click(screen.getByRole('button', { name: 'Close Nested' }));

    expect(screen.queryByRole('dialog', { name: 'Nested Dialog' })).toBeNull();
    expect(screen.getByRole('dialog', { name: 'Parent Dialog' })).toBeVisible();
    expect(nestedTrigger).not.toHaveFocus();
    expect(outerFallback).not.toHaveFocus();
  });

  it('respects custom onCloseAutoFocus calling event.preventDefault()', async () => {
    const user = userEvent.setup();
    const customTarget = document.createElement('button');
    customTarget.textContent = 'Custom Target';
    document.body.appendChild(customTarget);

    try {
      render(
        <TestDialogHarness
          onCloseAutoFocus={(event) => {
            event.preventDefault();
            customTarget.focus();
          }}
        />,
      );

      await user.click(screen.getByRole('button', { name: 'Open Primary' }));
      await user.click(screen.getByRole('button', { name: 'Close Primary' }));

      expect(customTarget).toHaveFocus();
    } finally {
      customTarget.remove();
    }
  });
});
