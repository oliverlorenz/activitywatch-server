import { Router, type Request, type Response } from 'express';
import { rateLimit } from 'express-rate-limit';
import { z } from 'zod';
import { secretsMatch } from './auth/secret.js';
import { secondsFromNow, type TokenCodec } from './auth/token-codec.js';
import type { Config } from './config.js';
import { availableScopes, formatIssues, type ServiceDefinition } from './definition.js';

const MAX_EXPIRY_DAYS = 365;

/** Issues long-lived tokens for scripts and clients without OAuth support. */
export function createTokenRouter<C extends Record<string, unknown>, S>(
  definition: ServiceDefinition<C, S>,
  config: Config,
  codec: TokenCodec,
): Router {
  const router = Router();
  const bodySchema = z.object({
    masterSecret: z.string(),
    scopes: z.array(z.enum(availableScopes(definition))).min(1),
    sub: z.string().default('api-client'),
    expiresInDays: z.number().int().min(1).max(MAX_EXPIRY_DAYS).default(90),
    credentials: definition.credentialsSchema.optional(),
  });
  const limit = rateLimit({
    windowMs: 15 * 60 * 1000,
    limit: 10,
    skipSuccessfulRequests: true,
    standardHeaders: true,
    legacyHeaders: false,
  });

  router.post('/', limit, async (req: Request, res: Response) => {
    const parsed = bodySchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: formatIssues(parsed.error) });
      return;
    }
    const { masterSecret, scopes, sub, expiresInDays, credentials } = parsed.data;
    if (!secretsMatch(masterSecret, config.masterSecret)) {
      res.status(401).json({ error: 'Invalid master secret' });
      return;
    }
    const token = await codec.seal(
      'access',
      { sub, scopes, credentials },
      secondsFromNow(expiresInDays * 24 * 60 * 60),
    );
    res.json({ token });
  });

  return router;
}
