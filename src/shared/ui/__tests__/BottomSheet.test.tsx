import { cleanup, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { BottomSheet } from '../BottomSheet';

describe('BottomSheet', () => {
  afterEach(() => {
    cleanup();
    vi.restoreAllMocks();
  });

  it('links aria-describedby to the rendered description element when description is provided', () => {
    render(
      <BottomSheet
        open={true}
        onOpenChange={vi.fn()}
        title="メンバー調整"
        description="参加メンバーの追加や休憩を切り替えられます"
      >
        <div>Sheet Body</div>
      </BottomSheet>,
    );

    const dialog = screen.getByRole('dialog', { name: 'メンバー調整' });
    const description = screen.getByText(
      '参加メンバーの追加や休憩を切り替えられます',
    );

    expect(dialog).toBeVisible();
    expect(description).toBeVisible();
    expect(description.id).not.toBe('');
    expect(dialog).toHaveAttribute('aria-describedby', description.id);
    expect(dialog).toHaveAccessibleDescription(
      '参加メンバーの追加や休憩を切り替えられます',
    );
  });

  it('links aria-describedby to the sr-only description element when hideHeader is true', () => {
    render(
      <BottomSheet
        open={true}
        onOpenChange={vi.fn()}
        title="公平性チェック"
        description="全ラウンドの出場バランスを表示します"
        hideHeader={true}
      >
        <div>Hidden Header Body</div>
      </BottomSheet>,
    );

    const dialog = screen.getByRole('dialog', { name: '公平性チェック' });
    const heading = screen.getByRole('heading', { name: '公平性チェック' });
    const description =
      screen.getByText('全ラウンドの出場バランスを表示します');

    expect(heading).toHaveClass('sr-only');
    expect(description).toHaveClass('sr-only');
    expect(description.id).not.toBe('');
    expect(dialog).toHaveAttribute('aria-describedby', description.id);
    expect(dialog).toHaveAccessibleDescription(
      '全ラウンドの出場バランスを表示します',
    );
  });

  it('omits aria-describedby without console warnings when description is omitted', () => {
    const warnSpy = vi
      .spyOn(console, 'warn')
      .mockImplementation(() => undefined);
    const errorSpy = vi
      .spyOn(console, 'error')
      .mockImplementation(() => undefined);

    render(
      <BottomSheet open={true} onOpenChange={vi.fn()} title="メニュー">
        <div>Menu Body</div>
      </BottomSheet>,
    );

    const dialog = screen.getByRole('dialog', { name: 'メニュー' });

    expect(dialog).toBeVisible();
    expect(dialog).not.toHaveAttribute('aria-describedby');
    expect(warnSpy).not.toHaveBeenCalled();
    expect(errorSpy).not.toHaveBeenCalled();
  });

  it('omits aria-describedby without console warnings when description is empty', () => {
    const warnSpy = vi
      .spyOn(console, 'warn')
      .mockImplementation(() => undefined);
    const errorSpy = vi
      .spyOn(console, 'error')
      .mockImplementation(() => undefined);

    render(
      <BottomSheet
        open={true}
        onOpenChange={vi.fn()}
        title="メニュー"
        description=""
      >
        <div>Menu Body</div>
      </BottomSheet>,
    );

    const dialog = screen.getByRole('dialog', { name: 'メニュー' });

    expect(dialog).toBeVisible();
    expect(dialog).not.toHaveAttribute('aria-describedby');
    expect(warnSpy).not.toHaveBeenCalled();
    expect(errorSpy).not.toHaveBeenCalled();
  });
});
