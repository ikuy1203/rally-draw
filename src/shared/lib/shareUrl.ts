import { normalizeAppBasePath } from './basePath';

export interface ShareLocationLike {
  readonly hash: string;
}

export interface ExtractedShareLocation {
  readonly hasShare: boolean;
  readonly rawShare: string;
  readonly cleanedHash: string;
}

function getHashBody(hash: string): string {
  return hash.startsWith('#') ? hash.slice(1) : hash;
}

/**
 * Builds a client-side fragment share URL (`/match#share=<token>`) so session
 * payloads stay out of HTTP requests and server/proxy access logs.
 */
export function buildMatchShareUrl(
  encoded: string,
  origin: string,
  basePath?: string,
): string {
  const normalizedBasePath = normalizeAppBasePath(basePath);

  return `${origin}${normalizedBasePath}/match#share=${encoded}`;
}

export function hasShareInLocation(location: ShareLocationLike): boolean {
  const hashBody = getHashBody(location.hash);

  return hashBody.length > 0 && new URLSearchParams(hashBody).has('share');
}

export function extractShareFromLocation(
  location: ShareLocationLike,
): ExtractedShareLocation {
  const hashBody = getHashBody(location.hash);

  if (hashBody.length === 0) {
    return {
      hasShare: false,
      rawShare: '',
      cleanedHash: location.hash,
    };
  }

  const hashParams = new URLSearchParams(hashBody);

  if (!hashParams.has('share')) {
    return {
      hasShare: false,
      rawShare: '',
      cleanedHash: location.hash,
    };
  }

  const rawShare = hashParams.get('share') ?? '';
  hashParams.delete('share');
  const remainingHash = hashParams.toString();

  return {
    hasShare: true,
    rawShare,
    cleanedHash: remainingHash ? `#${remainingHash}` : '',
  };
}
