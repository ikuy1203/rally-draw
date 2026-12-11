import { describe, expect, it } from 'vitest';
import { cn } from '@/shared/lib/cn';

describe('cn', () => {
  it('preserves Stitch font-size tokens alongside text color utilities', () => {
    expect(cn('text-mono-timer font-mono font-bold text-emerald-800')).toBe(
      'text-mono-timer font-mono font-bold text-emerald-800',
    );
  });

  it('merges conflicting Stitch font-size tokens cleanly', () => {
    expect(cn('text-body-sm text-label-lg')).toBe('text-label-lg');
  });

  it('merges conflicting semantic text color tokens cleanly', () => {
    expect(cn('text-ink-primary text-danger')).toBe('text-danger');
  });
});
