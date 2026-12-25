import type { Request, Response, NextFunction, RequestHandler } from 'express';
import type { Config } from '../config.js';
import type { TokenCodec } from './token-codec.js';

export type Auth = {
  token: string;
  scopes: string[];
  credentials: Record<string, unknown> | undefined;
};

export function readAuth(res: Response): Auth {
  return (res.locals as { auth: Auth }).auth;
}

export function requireAccessToken(codec: TokenCodec, config: Config): RequestHandler {
  // RFC 9728 inserts the well-known segment between host and path.
  const metadata = `${config.publicUrl}/.well-known/oauth-protected-resource${config.basePath}/mcp`;
  return async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    const header = req.headers.authorization ?? '';
    const token = header.startsWith('Bearer ') ? header.slice('Bearer '.length) : '';
    const claims = await codec.open('access', token).catch(() => undefined);
    if (claims === undefined) {
      const error = token === '' ? '' : ', error="invalid_token"';
      res.setHeader('WWW-Authenticate', `Bearer resource_metadata="${metadata}"${error}`);
      res.status(401).json({ error: 'Missing, invalid or expired token' });
      return;
    }
    res.locals['auth'] = { token, scopes: claims.scopes, credentials: claims.credentials };
    next();
  };
}
