import { MemoryRouter, Route, Routes } from 'react-router';
import { cleanup, render } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { AppShell } from '@/app/AppShell';
import { MatchMenuSheet } from '@/features/match/MatchMenuSheet';
import { BottomSheet } from '@/shared/ui';
import { createInitialSessionState, useSessionStore } from '@/state';

interface CompilerRuntimeModule {
  readonly c: (size: number) => unknown[];
}

const { compilerCacheSpy } = vi.hoisted(() => ({
  compilerCacheSpy: vi.fn<(size: number) => void>(),
}));

vi.mock('react/compiler-runtime', async (importOriginal) => {
  const actual = await importOriginal<CompilerRuntimeModule>();

  return {
    ...actual,
    c: (size: number) => {
      compilerCacheSpy(size);

      return actual.c(size);
    },
  };
});

describe('React Compiler integration in Vitest', () => {
  afterEach(() => {
    cleanup();
  });

  beforeEach(() => {
    compilerCacheSpy.mockClear();
    useSessionStore.setState({
      ...createInitialSessionState(),
    });
  });

  it('executes BottomSheet and useDialogFocusRestore with react/compiler-runtime useMemoCache slots', () => {
    // Radix Dialog primitives live in node_modules (excluded from React Compiler),
    // and Dialog.Portal does not mount children while open={false}, so BottomSheet
    // and its useDialogFocusRestore hook are the sole compiled units in this render.
    render(
      <BottomSheet open={false} onOpenChange={vi.fn()} title="テスト">
        <div>Body</div>
      </BottomSheet>,
    );

    expect(compilerCacheSpy).toHaveBeenCalledTimes(2);

    for (const [size] of compilerCacheSpy.mock.calls) {
      expect(Number.isInteger(size)).toBe(true);
      expect(size).toBeGreaterThan(0);
    }
  });

  it('executes MatchMenuSheet with its own react/compiler-runtime useMemoCache slots', () => {
    // Precondition: with open={false}, Radix Dialog.Portal skips mounting menu
    // content, so MatchMenuSheet renders only a single compiled child (BottomSheet,
    // which allocates 2 slots: itself + useDialogFocusRestore). Pinning exact call
    // counts (2 for BottomSheet, 3 for MatchMenuSheet) ensures all units allocate
    // useMemoCache slots and alerts if a new compiled child is introduced when closed.
    const sheetView = render(
      <BottomSheet open={false} onOpenChange={vi.fn()} title="テスト">
        <div>Body</div>
      </BottomSheet>,
    );
    const bottomSheetCallCount = compilerCacheSpy.mock.calls.length;

    sheetView.unmount();
    compilerCacheSpy.mockClear();

    render(
      <MatchMenuSheet
        open={false}
        onOpenChange={vi.fn()}
        timerEnabled={false}
        totalRounds={4}
        onOpenAnalytics={vi.fn()}
        onOpenShare={vi.fn()}
        onToggleTimer={vi.fn()}
        onExtendRounds={vi.fn()}
        onReshuffle={vi.fn()}
        onNavigateSetup={vi.fn()}
        onResetSession={vi.fn()}
      />,
    );

    expect(bottomSheetCallCount).toBe(2);
    expect(compilerCacheSpy).toHaveBeenCalledTimes(bottomSheetCallCount + 1);

    for (const [size] of compilerCacheSpy.mock.calls) {
      expect(Number.isInteger(size)).toBe(true);
      expect(size).toBeGreaterThan(0);
    }
  });

  it('executes AppShell with react/compiler-runtime useMemoCache slots', () => {
    // ErrorBoundary is a class component and router/Radix primitives live in node_modules, so AppShell is the only compiled component in this tree.
    render(
      <MemoryRouter initialEntries={['/']}>
        <Routes>
          <Route path="/" element={<AppShell />}>
            <Route index element={<div>Index</div>} />
          </Route>
        </Routes>
      </MemoryRouter>,
    );

    expect(compilerCacheSpy).toHaveBeenCalledTimes(1);

    for (const [size] of compilerCacheSpy.mock.calls) {
      expect(Number.isInteger(size)).toBe(true);
      expect(size).toBeGreaterThan(0);
    }
  });
});
