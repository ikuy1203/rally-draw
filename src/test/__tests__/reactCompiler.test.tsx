import { cleanup, render } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { MatchMenuSheet } from '@/features/match/MatchMenuSheet';
import { BottomSheet } from '@/shared/ui';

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
  });

  it('executes BottomSheet with react/compiler-runtime useMemoCache slots', () => {
    render(
      <BottomSheet open={false} onOpenChange={vi.fn()} title="テスト">
        <div>Body</div>
      </BottomSheet>,
    );

    expect(compilerCacheSpy).toHaveBeenCalled();

    for (const [size] of compilerCacheSpy.mock.calls) {
      expect(Number.isInteger(size)).toBe(true);
      expect(size).toBeGreaterThan(0);
    }
  });

  it('executes MatchMenuSheet with its own react/compiler-runtime useMemoCache slots', () => {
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

    expect(bottomSheetCallCount).toBeGreaterThan(0);
    expect(compilerCacheSpy.mock.calls.length).toBeGreaterThan(
      bottomSheetCallCount,
    );

    for (const [size] of compilerCacheSpy.mock.calls) {
      expect(Number.isInteger(size)).toBe(true);
      expect(size).toBeGreaterThan(0);
    }
  });
});
