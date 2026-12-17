import { cleanup, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { MatchMenuSheet } from '../MatchMenuSheet';

describe('MatchMenuSheet', () => {
  afterEach(() => {
    cleanup();
  });

  it('enables reshuffle button by default when canReshuffle is omitted and invokes callbacks on click', async () => {
    const user = userEvent.setup();
    const onOpenChange = vi.fn();
    const onReshuffle = vi.fn();

    render(
      <MatchMenuSheet
        open={true}
        onOpenChange={onOpenChange}
        timerEnabled={false}
        totalRounds={4}
        onOpenAnalytics={vi.fn()}
        onOpenShare={vi.fn()}
        onToggleTimer={vi.fn()}
        onExtendRounds={vi.fn()}
        onReshuffle={onReshuffle}
        onNavigateSetup={vi.fn()}
        onResetSession={vi.fn()}
      />,
    );

    const reshuffleButton = screen.getByRole('button', {
      name: '残り試合を再シャッフル',
    });

    expect(reshuffleButton).toBeEnabled();

    await user.click(reshuffleButton);

    expect(onReshuffle).toHaveBeenCalledTimes(1);
    expect(onOpenChange).toHaveBeenCalledWith(false);
  });

  it('disables reshuffle button when canReshuffle is false', () => {
    render(
      <MatchMenuSheet
        open={true}
        onOpenChange={vi.fn()}
        timerEnabled={false}
        totalRounds={4}
        canReshuffle={false}
        onOpenAnalytics={vi.fn()}
        onOpenShare={vi.fn()}
        onToggleTimer={vi.fn()}
        onExtendRounds={vi.fn()}
        onReshuffle={vi.fn()}
        onNavigateSetup={vi.fn()}
        onResetSession={vi.fn()}
      />,
    );

    expect(
      screen.getByRole('button', { name: '残り試合を再シャッフル' }),
    ).toBeDisabled();
  });
});
