import { normalizeAppBasePath } from './basePath';

export interface ShareLocationLike {
  readonly pathname: string;
  readonly search: string;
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
  basePath: string = normalizeAppBasePath(),
): string {
  return `${origin}${basePath}/match#share=${encoded}`;
}

export function hasShareInLocation(
  location: Pick<ShareLocationLike, 'hash'>,
): boolean {
  const hashBody = getHashBody(location.hash);

  return hashBody.length > 0 && new URLSearchParams(hashBody).has('share');
}

export function extractShareFromLocation(
  location: Pick<ShareLocationLike, 'hash'>,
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
