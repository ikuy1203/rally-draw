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

  it.each([
    { hideHeader: false, label: 'ASCII whitespace', value: '   \t\n  ' },
    { hideHeader: true, label: 'ASCII whitespace', value: '   \t\n  ' },
    {
      hideHeader: false,
      label: 'full-width space and NBSP',
      value: '\u3000\u00a0',
    },
    {
      hideHeader: true,
      label: 'full-width space and NBSP',
      value: '\u3000\u00a0',
    },
  ])(
    'omits Dialog.Description and aria-describedby without console warnings when description is $label (hideHeader=$hideHeader)',
    ({ hideHeader, value }) => {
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
          description={value}
          hideHeader={hideHeader}
        >
          <div>Menu Body</div>
        </BottomSheet>,
      );

      const dialog = screen.getByRole('dialog', { name: 'メニュー' });

      expect(dialog).toBeVisible();
      expect(dialog).not.toHaveAttribute('aria-describedby');
      expect(dialog).not.toHaveAccessibleDescription();
      expect(dialog.querySelector('p')).toBeNull();
      expect(warnSpy).not.toHaveBeenCalled();
      expect(errorSpy).not.toHaveBeenCalled();
    },
  );

  it('trims leading and trailing whitespace around a non-empty description', () => {
    render(
      <BottomSheet
        open={true}
        onOpenChange={vi.fn()}
        title="メンバー調整"
        description="  参加メンバーの追加や休憩を切り替えられます  "
      >
        <div>Sheet Body</div>
      </BottomSheet>,
    );

    const dialog = screen.getByRole('dialog', { name: 'メンバー調整' });
    const descriptionElements = dialog.querySelectorAll('p');
    const description = screen.getByText(
      '参加メンバーの追加や休憩を切り替えられます',
    );

    expect(descriptionElements).toHaveLength(1);
    expect(descriptionElements[0]).toBe(description);
    expect(description).toBeVisible();
    expect(description.textContent).toBe(
      '参加メンバーの追加や休憩を切り替えられます',
    );
    expect(description.id).not.toBe('');
    expect(dialog).toHaveAttribute('aria-describedby', description.id);
    expect(dialog).toHaveAccessibleDescription(
      '参加メンバーの追加や休憩を切り替えられます',
    );
  });

  it.each([
    { clearedDescription: undefined, label: 'omitted' },
    { clearedDescription: '', label: 'empty' },
    { clearedDescription: '   \t\n\u3000  ', label: 'whitespace-only' },
  ])(
    'detaches and rebinds aria-describedby when description transitions through $label while open',
    ({ clearedDescription }) => {
      const warnSpy = vi
        .spyOn(console, 'warn')
        .mockImplementation(() => undefined);
      const errorSpy = vi
        .spyOn(console, 'error')
        .mockImplementation(() => undefined);
      const onOpenChange = vi.fn();

      const { rerender } = render(
        <BottomSheet
          open={true}
          onOpenChange={onOpenChange}
          title="メンバー調整"
          description="初期の説明"
        >
          <div>Sheet Body</div>
        </BottomSheet>,
      );

      const dialog = screen.getByRole('dialog', { name: 'メンバー調整' });
      const initialDescription = screen.getByText('初期の説明');

      expect(dialog.querySelectorAll('p')).toHaveLength(1);
      expect(initialDescription.id).not.toBe('');
      expect(dialog).toHaveAttribute('aria-describedby', initialDescription.id);
      expect(dialog).toHaveAccessibleDescription('初期の説明');

      rerender(
        <BottomSheet
          open={true}
          onOpenChange={onOpenChange}
          title="メンバー調整"
          description={clearedDescription}
        >
          <div>Sheet Body</div>
        </BottomSheet>,
      );

      expect(dialog).not.toHaveAttribute('aria-describedby');
      expect(dialog).not.toHaveAccessibleDescription();
      expect(dialog.querySelector('p')).toBeNull();

      rerender(
        <BottomSheet
          open={true}
          onOpenChange={onOpenChange}
          title="メンバー調整"
          description="  再表示の説明  "
        >
          <div>Sheet Body</div>
        </BottomSheet>,
      );

      const restoredDescription = screen.getByText('再表示の説明');

      expect(dialog.querySelectorAll('p')).toHaveLength(1);
      expect(restoredDescription.id).not.toBe('');
      expect(restoredDescription.textContent).toBe('再表示の説明');
      expect(dialog).toHaveAttribute(
        'aria-describedby',
        restoredDescription.id,
      );
      expect(dialog).toHaveAccessibleDescription('再表示の説明');

      expect(warnSpy).not.toHaveBeenCalled();
      expect(errorSpy).not.toHaveBeenCalled();
    },
  );

  it('rebinds and clears aria-describedby when hideHeader toggles while open', () => {
    const warnSpy = vi
      .spyOn(console, 'warn')
      .mockImplementation(() => undefined);
    const errorSpy = vi
      .spyOn(console, 'error')
      .mockImplementation(() => undefined);
    const onOpenChange = vi.fn();

    const { rerender } = render(
      <BottomSheet
        open={true}
        onOpenChange={onOpenChange}
        title="公平性チェック"
        description="シートの説明"
        hideHeader={false}
      >
        <div>Sheet Body</div>
      </BottomSheet>,
    );

    const dialog = screen.getByRole('dialog', { name: '公平性チェック' });
    const visibleDescription = screen.getByText('シートの説明');

    expect(dialog).toHaveAccessibleName('公平性チェック');
    expect(dialog.querySelectorAll('p')).toHaveLength(1);
    expect(visibleDescription).not.toHaveClass('sr-only');
    expect(visibleDescription.id).not.toBe('');
    expect(dialog).toHaveAttribute('aria-describedby', visibleDescription.id);
    expect(dialog).toHaveAccessibleDescription('シートの説明');

    rerender(
      <BottomSheet
        open={true}
        onOpenChange={onOpenChange}
        title="公平性チェック"
        description="シートの説明"
        hideHeader={true}
      >
        <div>Sheet Body</div>
      </BottomSheet>,
    );

    const hiddenDescription = screen.getByText('シートの説明');

    expect(dialog).toHaveAccessibleName('公平性チェック');
    expect(dialog.querySelectorAll('p')).toHaveLength(1);
    expect(hiddenDescription).toHaveClass('sr-only');
    expect(hiddenDescription.id).not.toBe('');
    expect(dialog).toHaveAttribute('aria-describedby', hiddenDescription.id);
    expect(dialog).toHaveAccessibleDescription('シートの説明');

    rerender(
      <BottomSheet
        open={true}
        onOpenChange={onOpenChange}
        title="公平性チェック"
        description="更新後の説明"
        hideHeader={false}
      >
        <div>Sheet Body</div>
      </BottomSheet>,
    );

    const updatedDescription = screen.getByText('更新後の説明');

    expect(dialog).toHaveAccessibleName('公平性チェック');
    expect(dialog.querySelectorAll('p')).toHaveLength(1);
    expect(updatedDescription).not.toHaveClass('sr-only');
    expect(updatedDescription.id).not.toBe('');
    expect(dialog).toHaveAttribute('aria-describedby', updatedDescription.id);
    expect(dialog).toHaveAccessibleDescription('更新後の説明');

    rerender(
      <BottomSheet
        open={true}
        onOpenChange={onOpenChange}
        title="公平性チェック"
        description="   "
        hideHeader={true}
      >
        <div>Sheet Body</div>
      </BottomSheet>,
    );

    expect(dialog).toHaveAccessibleName('公平性チェック');
    expect(dialog).not.toHaveAttribute('aria-describedby');
    expect(dialog).not.toHaveAccessibleDescription();
    expect(dialog.querySelector('p')).toBeNull();

    expect(warnSpy).not.toHaveBeenCalled();
    expect(errorSpy).not.toHaveBeenCalled();
  });
});
