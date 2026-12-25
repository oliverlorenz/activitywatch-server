import express, { Router, type Request, type Response } from 'express';
import { rateLimit, type RateLimitRequestHandler } from 'express-rate-limit';
import { z } from 'zod';
import { baseUrl, mcpResourceUrl, type Config } from '../config.js';
import {
  availableScopes,
  formatIssues,
  isPasswordless,
  type ServiceDefinition,
} from '../definition.js';
import type { ClientMetadataFetcher, ClientRegistration } from './client-metadata.js';
import { renderConsentPage, renderErrorPage } from './consent-page.js';
import { isAllowedRedirectUri, matchesRedirectUri } from './redirect-uri.js';
import { ReplayGuard } from './replay-guard.js';
import { secretsMatch, sha256 } from './secret.js';
import { secondsFromNow, type TokenCodec } from './token-codec.js';
import { acceptsAnySecret, findCredentialProblem } from './verify-credentials.js';

const CODE_TTL = 60;
const ACCESS_TTL = 60 * 60;
const REFRESH_TTL = 90 * 24 * 60 * 60;
const CLIENT_TTL = 365 * 24 * 60 * 60;
const WINDOW_MS = 15 * 60 * 1000;

const registrationSchema = z.object({
  redirect_uris: z
    .array(z.string().max(500).refine(isAllowedRedirectUri, 'must be https or http on localhost'))
    .min(1)
    .max(10),
  client_name: z.string().max(200).default('Unnamed client'),
});

type AuthorizationRequest = {
  client: ClientRegistration;
  clientId: string;
  redirectUri: string;
  codeChallenge: string;
  state: string | undefined;
  scopes: string[];
  hidden: Record<string, string>;
};

type OAuthRouterOptions<C extends Record<string, unknown>, S> = {
  definition: ServiceDefinition<C, S>;
  config: Config;
  codec: TokenCodec;
  fetchClientMetadata: ClientMetadataFetcher;
};

type Params = Partial<Record<string, string>>;

function stringValues(source: unknown): Params {
  if (typeof source !== 'object' || source === null) return {};
  return Object.fromEntries(
    Object.entries(source).filter(
      (entry): entry is [string, string] => typeof entry[1] === 'string',
    ),
  );
}

function limiter(limit: number, onlyFailures = false): RateLimitRequestHandler {
  return rateLimit({
    windowMs: WINDOW_MS,
    limit,
    skipSuccessfulRequests: onlyFailures,
    standardHeaders: true,
    legacyHeaders: false,
  });
}

/**
 * Minimal OAuth 2.1 authorization server for public clients (PKCE only). The
 * consent page is where the user stores the service credentials; they travel
 * encrypted inside the issued tokens.
 */
export function createOAuthRouter<C extends Record<string, unknown>, S>({
  definition,
  config,
  codec,
  fetchClientMetadata,
}: OAuthRouterOptions<C, S>): { discovery: Router; endpoints: Router } {
  const discovery = Router();
  const endpoints = Router();
  const replayGuard = new ReplayGuard();
  const issuer = baseUrl(config);
  const resource = mcpResourceUrl(config);
  const scopesSupported = availableScopes(definition);
  const passwordless = isPasswordless(definition, config.fixedCredentials);
  const enterableFields = Object.fromEntries(
    Object.entries(definition.credentialFields).filter(
      ([name]) => !Object.hasOwn(config.fixedCredentials, name),
    ),
  ) as typeof definition.credentialFields;
  const form = express.urlencoded({ extended: false, limit: '64kb' });

  const resourceMetadata = {
    resource,
    authorization_servers: [issuer],
    scopes_supported: scopesSupported,
    bearer_methods_supported: ['header'],
    resource_name: definition.title,
  };
  // Discovery lives at the host root with the base path appended (RFC 8414, RFC 9728),
  // so these routes are not mounted below the base path.
  discovery.get(
    [
      `/.well-known/oauth-protected-resource${config.basePath}`,
      `/.well-known/oauth-protected-resource${config.basePath}/mcp`,
    ],
    (_req, res) => {
      res.json(resourceMetadata);
    },
  );

  discovery.get(`/.well-known/oauth-authorization-server${config.basePath}`, (_req, res) => {
    res.json({
      issuer,
      authorization_endpoint: `${issuer}/authorize`,
      token_endpoint: `${issuer}/token`,
      registration_endpoint: `${issuer}/register`,
      scopes_supported: scopesSupported,
      response_types_supported: ['code'],
      grant_types_supported: ['authorization_code', 'refresh_token'],
      code_challenge_methods_supported: ['S256'],
      token_endpoint_auth_methods_supported: ['none'],
      client_id_metadata_document_supported: true,
      authorization_response_iss_parameter_supported: true,
    });
  });

  // Dynamic Client Registration: the client_id itself carries the registration.
  endpoints.post('/register', limiter(30), async (req: Request, res: Response) => {
    const parsed = registrationSchema.safeParse(req.body);
    if (!parsed.success) {
      res
        .status(400)
        .json({ error: 'invalid_client_metadata', error_description: formatIssues(parsed.error) });
      return;
    }
    const { redirect_uris: redirectUris, client_name: clientName } = parsed.data;
    const clientId = await codec.seal(
      'client',
      { redirectUris, clientName },
      secondsFromNow(CLIENT_TTL),
    );
    res.status(201).json({
      client_id: clientId,
      client_name: clientName,
      redirect_uris: redirectUris,
      grant_types: ['authorization_code', 'refresh_token'],
      response_types: ['code'],
      token_endpoint_auth_method: 'none',
    });
  });

  async function resolveClient(clientId: string): Promise<ClientRegistration | undefined> {
    try {
      return clientId.startsWith('https://')
        ? await fetchClientMetadata(clientId)
        : await codec.open('client', clientId);
    } catch {
      return undefined;
    }
  }

  function redirectBack(res: Response, redirectUri: string, params: Params): void {
    const url = new URL(redirectUri);
    const all: Params = { ...params, iss: issuer };
    for (const name of Object.keys(all)) {
      const value = all[name];
      if (value !== undefined) url.searchParams.set(name, value);
    }
    res.redirect(303, url.href);
  }

  /** Writes the error response itself and returns undefined if the request is invalid. */
  async function readAuthorizationRequest(
    params: Params,
    res: Response,
  ): Promise<AuthorizationRequest | undefined> {
    const { client_id: clientId = '', redirect_uri: redirectUri = '', state } = params;
    const client = await resolveClient(clientId);
    // Never redirect to a URI that has not been verified.
    if (client === undefined || !matchesRedirectUri(client.redirectUris, redirectUri)) {
      res.status(400).send(renderErrorPage('Unknown client or redirect URI.'));
      return undefined;
    }
    const fail = (error: string): undefined => {
      redirectBack(res, redirectUri, { error, state });
      return undefined;
    };
    if (params['response_type'] !== 'code') return fail('unsupported_response_type');
    const codeChallenge = params['code_challenge'] ?? '';
    if (codeChallenge === '' || params['code_challenge_method'] !== 'S256') {
      return fail('invalid_request');
    }
    const target = params['resource'];
    if (target !== undefined && target !== resource && target !== issuer) {
      return fail('invalid_target');
    }
    const requested = (params['scope'] ?? '').split(' ');
    const matching = scopesSupported.filter((scope) => requested.includes(scope));
    const hidden = Object.fromEntries(
      [
        'response_type',
        'client_id',
        'redirect_uri',
        'code_challenge',
        'code_challenge_method',
        'state',
        'scope',
        'resource',
      ].flatMap((name) => {
        const value = params[name];
        return value === undefined ? [] : [[name, value]];
      }),
    );
    return {
      client,
      clientId,
      redirectUri,
      codeChallenge,
      state,
      scopes: matching.length > 0 ? matching : scopesSupported,
      hidden,
    };
  }

  function sendConsentPage(
    res: Response,
    request: AuthorizationRequest,
    failure?: { status: number; message: string; checked: string[] },
  ): void {
    // Browsers apply form-action to the redirect after submit, so allow its origin.
    res.setHeader(
      'Content-Security-Policy',
      `default-src 'none'; style-src 'unsafe-inline'; base-uri 'none'; frame-ancestors 'none'; ` +
        `form-action 'self' ${new URL(request.redirectUri).origin}`,
    );
    res.setHeader('Cache-Control', 'no-store');
    res.status(failure?.status ?? 200).send(
      renderConsentPage({
        title: definition.title,
        action: `${config.basePath}/authorize`,
        clientName: request.client.clientName,
        redirectUri: request.redirectUri,
        hidden: request.hidden,
        credentialFields: enterableFields,
        askPassword: !passwordless,
        scopes: request.scopes,
        checkedScopes:
          failure?.checked ?? request.scopes.filter((scope) => scope.endsWith(':read')),
        error: failure?.message,
      }),
    );
  }

  endpoints.get('/authorize', limiter(60), async (req: Request, res: Response) => {
    const request = await readAuthorizationRequest(stringValues(req.query), res);
    if (request !== undefined) sendConsentPage(res, request);
  });

  endpoints.post('/authorize', limiter(10, true), form, async (req: Request, res: Response) => {
    const body = stringValues(req.body);
    const request = await readAuthorizationRequest(body, res);
    if (request === undefined) return;

    const granted: unknown = (req.body as Record<string, unknown>)['grant'];
    const checked = request.scopes.filter((scope) => [granted].flat().includes(scope));
    if (!passwordless && !secretsMatch(body['master_secret'] ?? '', config.masterSecret)) {
      sendConsentPage(res, request, { status: 401, message: 'Wrong access password.', checked });
      return;
    }
    if (checked.length === 0) {
      sendConsentPage(res, request, {
        status: 400,
        message: 'Select at least one permission.',
        checked,
      });
      return;
    }
    const entered = Object.fromEntries(
      Object.entries(body).flatMap(([name, value]) =>
        name.startsWith('credential.') && value !== ''
          ? [[name.slice('credential.'.length), value]]
          : [],
      ),
    );
    const credentials = definition.credentialsSchema.safeParse(entered);
    if (!credentials.success) {
      sendConsentPage(res, request, {
        status: 400,
        message: formatIssues(credentials.error),
        checked,
      });
      return;
    }
    const problem = await findCredentialProblem(definition, credentials.data);
    if (problem !== undefined) {
      sendConsentPage(res, request, { status: 400, message: problem, checked });
      return;
    }

    if (passwordless && (await acceptsAnySecret(definition, credentials.data))) {
      sendConsentPage(res, request, {
        status: 403,
        message: 'Login refused: the service does not verify credentials.',
        checked,
      });
      return;
    }

    const code = await codec.seal(
      'code',
      {
        clientId: request.clientId,
        redirectUri: request.redirectUri,
        codeChallenge: request.codeChallenge,
        scopes: checked,
        credentials: credentials.data,
      },
      secondsFromNow(CODE_TTL),
    );
    redirectBack(res, request.redirectUri, { code, state: request.state });
  });

  async function sendTokens(
    res: Response,
    grant: { clientId: string; scopes: string[]; credentials: Record<string, unknown> },
    refreshExpiresAt: number,
  ): Promise<void> {
    const { clientId, scopes, credentials } = grant;
    res.json({
      access_token: await codec.seal(
        'access',
        { sub: 'oauth', scopes, credentials },
        secondsFromNow(ACCESS_TTL),
      ),
      token_type: 'Bearer',
      expires_in: ACCESS_TTL,
      refresh_token: await codec.seal(
        'refresh',
        { clientId, scopes, credentials },
        refreshExpiresAt,
      ),
      scope: scopes.join(' '),
    });
  }

  endpoints.post('/token', limiter(100), form, async (req: Request, res: Response) => {
    res.setHeader('Cache-Control', 'no-store');
    const body = stringValues(req.body);
    const reject = (error: string): void => {
      res.status(400).json({ error });
    };

    if (body['grant_type'] === 'authorization_code') {
      const code = await codec.open('code', body['code'] ?? '').catch(() => undefined);
      const verifier = body['code_verifier'] ?? '';
      if (
        code === undefined ||
        code.clientId !== body['client_id'] ||
        code.redirectUri !== body['redirect_uri'] ||
        sha256(verifier).toString('base64url') !== code.codeChallenge ||
        !replayGuard.consume(code.id, code.expiresAt)
      ) {
        reject('invalid_grant');
        return;
      }
      await sendTokens(res, code, secondsFromNow(REFRESH_TTL));
      return;
    }

    if (body['grant_type'] === 'refresh_token') {
      const token = await codec.open('refresh', body['refresh_token'] ?? '').catch(() => undefined);
      if (
        token === undefined ||
        token.clientId !== body['client_id'] ||
        !replayGuard.consume(token.id, token.expiresAt)
      ) {
        reject('invalid_grant');
        return;
      }
      // Rotation keeps the original expiry, so a grant ends after REFRESH_TTL.
      await sendTokens(res, token, token.expiresAt);
      return;
    }

    reject('unsupported_grant_type');
  });

  return { discovery, endpoints };
}
