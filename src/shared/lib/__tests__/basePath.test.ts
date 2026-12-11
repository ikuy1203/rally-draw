import { describe, expect, it } from 'vitest';
import { normalizeAppBasePath } from '@/shared/lib/basePath';

describe('normalizeAppBasePath', () => {
  it.each([
    ['/', ''],
    ['/rally-draw/', '/rally-draw'],
    ['/rally-draw', '/rally-draw'],
    ['/a/b///', '/a/b'],
    ['./', ''],
    ['', ''],
  ])('normalizes %j to %j', (input, expected) => {
    expect(normalizeAppBasePath(input)).toBe(expected);
  });
});
