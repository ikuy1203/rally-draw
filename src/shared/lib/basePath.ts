/**
 * Normalizes Vite's `BASE_URL` into a leading-slash path prefix without a
 * trailing slash (`''` for root `'/'` or relative `'./'` bases, `'/sub'` for
 * `'/sub/'`) so router `basename` and share URL builders stay consistent.
 */
export function normalizeAppBasePath(
  baseUrl: string = import.meta.env.BASE_URL,
): string {
  if (!baseUrl.startsWith('/')) {
    return '';
  }

  return baseUrl.replace(/\/+$/, '');
}
