const LOOPBACK_HOSTS = ['localhost', '127.0.0.1', '[::1]'];

function parse(value: string): URL | undefined {
  return URL.canParse(value) ? new URL(value) : undefined;
}

export function isAllowedRedirectUri(value: string): boolean {
  const url = parse(value);
  if (url === undefined || url.hash !== '') return false;
  if (url.protocol === 'https:') return true;
  return url.protocol === 'http:' && LOOPBACK_HOSTS.includes(url.hostname);
}

/** Exact match, except that loopback redirects may use any port (RFC 8252 §7.3). */
export function matchesRedirectUri(registered: readonly string[], requested: string): boolean {
  if (registered.includes(requested)) return true;
  const url = parse(requested);
  if (url === undefined || url.protocol !== 'http:' || !LOOPBACK_HOSTS.includes(url.hostname)) {
    return false;
  }
  url.port = '';
  return registered.some((entry) => {
    const candidate = parse(entry);
    if (candidate === undefined) return false;
    candidate.port = '';
    return candidate.href === url.href;
  });
}
