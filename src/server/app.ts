import express, { type NextFunction, type Request, type Response } from 'express';
import helmet from 'helmet';
import morgan from 'morgan';
import swaggerUi from 'swagger-ui-express';
import { requireAccessToken } from './auth/bearer.js';
import { fetchClientMetadata, type ClientMetadataFetcher } from './auth/client-metadata.js';
import { createOAuthRouter } from './auth/oauth-router.js';
import { TokenCodec } from './auth/token-codec.js';
import { mcpResourceUrl, type Config } from './config.js';
import {
  assertValidDefinition,
  withFixedCredentials,
  type ServiceDefinition,
} from './definition.js';
import { createMcpRequestHandler } from './mcp.js';
import { createOpenApiSpec } from './openapi.js';
import { createRestRouter } from './rest-router.js';
import { createTokenRouter } from './token-router.js';

function errorHandler(err: unknown, _req: Request, res: Response, _next: NextFunction): void {
  const message = err instanceof Error ? err.message : 'Internal server error';
  const status = (err as { status?: number }).status ?? 500;
  if (status >= 500) console.error(err);
  res.status(status).json({ error: message });
}

export function createApp<C extends Record<string, unknown>, S>(
  definition: ServiceDefinition<C, S>,
  config: Config,
  clientMetadataFetcher: ClientMetadataFetcher = fetchClientMetadata,
): express.Application {
  assertValidDefinition(definition);
  const effective = withFixedCredentials(definition, config.fixedCredentials);
  const codec = new TokenCodec(config.jwtSecret, definition.name, mcpResourceUrl(config));
  const auth = requireAccessToken(codec, config);
  const app = express();

  app.set('trust proxy', config.trustProxy);
  app.use(helmet());
  // Without the query string: OAuth requests carry state and challenges there.
  morgan.token('path', (req: Request) => req.originalUrl.split('?')[0]);
  app.use(
    morgan(':remote-addr ":method :path" :status :response-time ms', {
      skip: () => process.env['NODE_ENV'] === 'test',
    }),
  );
  app.use(express.json({ limit: '1mb' }));

  const oauth = createOAuthRouter({
    definition: effective,
    config,
    codec,
    fetchClientMetadata: clientMetadataFetcher,
  });
  const router = express.Router();

  router.get('/health', (_req, res) => {
    res.json({ status: 'ok', uptime: process.uptime() });
  });
  router.get('/version', (_req, res) => {
    res.json({ version: process.env['APP_VERSION'] ?? 'dev' });
  });
  router.use(
    '/docs',
    swaggerUi.serve,
    swaggerUi.setup(createOpenApiSpec(definition, config.basePath)),
  );
  router.use(oauth.endpoints);
  router.use('/api/v1/token', createTokenRouter(effective, config, codec));
  router.use('/api/v1', auth, createRestRouter(effective));
  router.all('/mcp', auth, createMcpRequestHandler(effective));
  router.get('/', (_req, res) => {
    res.redirect(302, `${config.basePath}/docs`);
  });

  app.use(oauth.discovery);
  app.use(config.basePath === '' ? '/' : config.basePath, router);
  app.use((_req, res) => {
    res.status(404).json({ error: 'Not found' });
  });
  app.use(errorHandler);

  return app;
}
