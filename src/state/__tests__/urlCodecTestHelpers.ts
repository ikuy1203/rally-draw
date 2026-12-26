import { SHARE_WIRE_VERSION } from '../urlCodec';

export const validCompactBase = {
  w: SHARE_WIRE_VERSION,
  c: [0, [1], 2, 600, 0, 1],
  p: [1, 2, 3, 4],
  i: 0,
};

export function encodeRawObject(payload: unknown): string {
  const bytes = new TextEncoder().encode(JSON.stringify(payload));
  let binary = '';

  for (const byte of bytes) {
    binary += String.fromCharCode(byte);
  }

  return btoa(binary)
    .replace(/\+/g, '-')
    .replace(/\//g, '_')
    .replace(/=+$/, '');
}

export function decodeRawWire(encoded: string): Record<string, unknown> {
  const padded = encoded
    .replace(/-/g, '+')
    .replace(/_/g, '/')
    .padEnd(Math.ceil(encoded.length / 4) * 4, '=');
  const binary = atob(padded);
  const bytes = new Uint8Array(binary.length);

  for (let i = 0; i < binary.length; i += 1) {
    bytes[i] = binary.charCodeAt(i);
  }

  return JSON.parse(
    new TextDecoder('utf-8', { fatal: true }).decode(bytes),
  ) as Record<string, unknown>;
}
