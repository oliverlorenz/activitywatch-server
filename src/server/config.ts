export type Config = {
  port: number;
  /** Public origin of this server, e.g. `https://example.com`. */
  publicUrl: string;
  /** Path prefix for every route, e.g. `/nextcloud`. Empty for the root. */
  basePath: string;
  jwtSecret: string;
  /** Required to issue tokens, both via `POST /api/v1/token` and the OAuth consent page. */
  masterSecret: string;
  /** Number of reverse proxies in front of the server. */
  trustProxy: number;
};

const MIN_SECRET_LENGTH = 16;

function requireEnv(env: NodeJS.ProcessEnv, name: string): string {
  const value = env[name];
  if (value === undefined || value === '') {
    throw new Error(`Missing required environment variable: ${name}`);
  }
  return value;
}

function requireSecret(env: NodeJS.ProcessEnv, name: string): string {
  const value = requireEnv(env, name);
  if (value.length < MIN_SECRET_LENGTH) {
    throw new Error(`${name} must be at least ${MIN_SECRET_LENGTH} characters long`);
  }
  return value;
}

function parsePublicUrl(value: string): string {
  const url = new URL(value);
  const isLoopback = ['localhost', '127.0.0.1', '[::1]'].includes(url.hostname);
  if (url.protocol !== 'https:' && !(url.protocol === 'http:' && isLoopback)) {
    throw new Error('PUBLIC_URL must use https (http is only allowed for localhost)');
  }
  if (url.pathname !== '/' || url.search !== '' || url.hash !== '') {
    throw new Error('PUBLIC_URL must be an origin without path, query or fragment');
  }
  return url.origin;
}

function parseBasePath(value: string): string {
  const path = value.replace(/^\/+|\/+$/g, '');
  if (path === '') return '';
  if (!/^[\w.~-]+(\/[\w.~-]+)*$/.test(path)) {
    throw new Error('BASE_PATH may only contain letters, digits, ".", "_", "~", "-" and "/"');
  }
  return `/${path}`;
}

export function loadConfig(env: NodeJS.ProcessEnv): Config {
  return {
    port: Number(env['PORT'] ?? '3000'),
    publicUrl: parsePublicUrl(requireEnv(env, 'PUBLIC_URL')),
    basePath: parseBasePath(env['BASE_PATH'] ?? ''),
    jwtSecret: requireSecret(env, 'JWT_SECRET'),
    masterSecret: requireSecret(env, 'TOKEN_MASTER_SECRET'),
    trustProxy: Number(env['TRUST_PROXY'] ?? '0'),
  };
}

/** Public URL including the base path; the OAuth issuer. */
export function baseUrl(config: Config): string {
  return `${config.publicUrl}${config.basePath}`;
}

export function mcpResourceUrl(config: Config): string {
  return `${baseUrl(config)}/mcp`;
}
