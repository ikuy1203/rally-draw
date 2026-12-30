import { describe, expect, it } from 'vitest';
import {
  buildMatchShareUrl,
  extractShareFromLocation,
  hasShareInLocation,
} from '@/shared/lib/shareUrl';

describe('shareUrl helpers', () => {
  it('builds /match#share= URLs for root, sub-path, trailing-slash, and empty origins', () => {
    expect(
      buildMatchShareUrl('abc_123', 'https://rallydraw.ikuy1203.com', ''),
    ).toBe('https://rallydraw.ikuy1203.com/match#share=abc_123');
    expect(
      buildMatchShareUrl('abc_123', 'https://rallydraw.ikuy1203.com', '/'),
    ).toBe('https://rallydraw.ikuy1203.com/match#share=abc_123');
    expect(
      buildMatchShareUrl('abc_123', 'https://example.com', '/rally-draw'),
    ).toBe('https://example.com/rally-draw/match#share=abc_123');
    expect(
      buildMatchShareUrl('abc_123', 'https://example.com', '/rally-draw/'),
    ).toBe('https://example.com/rally-draw/match#share=abc_123');
    expect(buildMatchShareUrl('abc_123', '', '')).toBe('/match#share=abc_123');
  });

  it('detects and extracts #share= from fragment while removing all share entries', () => {
    expect(hasShareInLocation({ hash: '#share=token_1' })).toBe(true);
    expect(extractShareFromLocation({ hash: '#share=token_1' })).toEqual({
      hasShare: true,
      rawShare: 'token_1',
      cleanedHash: '',
    });

    expect(
      extractShareFromLocation({ hash: '#foo=1&share=token_2&bar=3' }),
    ).toEqual({
      hasShare: true,
      rawShare: 'token_2',
      cleanedHash: '#foo=1&bar=3',
    });

    expect(
      extractShareFromLocation({
        hash: '#share=first&share=second&keep=1',
      }),
    ).toEqual({
      hasShare: true,
      rawShare: 'first',
      cleanedHash: '#keep=1',
    });

    expect(hasShareInLocation({ hash: 'share=token_no_hash' })).toBe(true);
    expect(extractShareFromLocation({ hash: 'share=token_no_hash' })).toEqual({
      hasShare: true,
      rawShare: 'token_no_hash',
      cleanedHash: '',
    });
  });

  it('handles empty #share= and bare #share tokens as present with empty rawShare', () => {
    expect(hasShareInLocation({ hash: '#share=' })).toBe(true);
    expect(extractShareFromLocation({ hash: '#share=' })).toEqual({
      hasShare: true,
      rawShare: '',
      cleanedHash: '',
    });

    expect(hasShareInLocation({ hash: '#share' })).toBe(true);
    expect(extractShareFromLocation({ hash: '#share' })).toEqual({
      hasShare: true,
      rawShare: '',
      cleanedHash: '',
    });
  });

  it('ignores unrelated anchors and preserves original hash verbatim', () => {
    expect(hasShareInLocation({ hash: '' })).toBe(false);
    expect(hasShareInLocation({ hash: '#' })).toBe(false);
    expect(hasShareInLocation({ hash: '#details' })).toBe(false);

    expect(extractShareFromLocation({ hash: '#details' })).toEqual({
      hasShare: false,
      rawShare: '',
      cleanedHash: '#details',
    });
    expect(extractShareFromLocation({ hash: '' })).toEqual({
      hasShare: false,
      rawShare: '',
      cleanedHash: '',
    });
  });
});
