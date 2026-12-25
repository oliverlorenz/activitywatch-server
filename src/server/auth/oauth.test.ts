import { createHash } from 'node:crypto';
import type express from 'express';
import request from 'supertest';
import { beforeEach, describe, expect, it } from 'vitest';
import { createApp } from '../app.js';
import { demoConfig, demoCredentials, demoService } from '../demo.mocks.js';
import { findCredentialProblem } from './verify-credentials.js';

const REDIRECT = 'https://client.example.com/callback';
const VERIFIER = 'a-code-verifier-that-is-long-enough-for-pkce-0123456789';
const CHALLENGE = createHash('sha256').update(VERIFIER).digest('base64url');
const CIMD_ID = 'https://client.example.com/client.json';

let app: express.Application;
let clientId: string;

function authorizeParams(override: Record<string, string> = {}): Record<string, string> {
  return {
    response_type: 'code',
    client_id: clientId,
    redirect_uri: REDIRECT,
    code_challenge: CHALLENGE,
    code_challenge_method: 'S256',
    state: 'xyz',
    ...override,
  };
}

function submit(override: Record<string, string> = {}): request.Test {
  return request(app)
    .post('/authorize')
    .type('form')
    .send({
      ...authorizeParams(),
      master_secret: demoConfig.masterSecret,
      'credential.baseUrl': demoCredentials.baseUrl,
      'credential.apiKey': demoCredentials.apiKey,
      grant: 'demo:read',
      ...override,
    });
}

async function obtainCode(): Promise<string> {
  const response = await submit();
  return new URL(response.headers['location']!).searchParams.get('code')!;
}

function exchange(body: Record<string, string>): request.Test {
  return request(app)
    .post('/token')
    .type('form')
    .send({ client_id: clientId, ...body });
}

function codeGrant(code: string): Record<string, string> {
  return {
    grant_type: 'authorization_code',
    code,
    redirect_uri: REDIRECT,
    code_verifier: VERIFIER,
  };
}

describe('OAuth authorization server', () => {
  beforeEach(async () => {
    app = createApp(demoService, demoConfig, (id) =>
      id === CIMD_ID
        ? Promise.resolve({ redirectUris: [REDIRECT], clientName: 'Metadata client' })
        : Promise.reject(new Error('unknown')),
    );
    const response = await request(app)
      .post('/register')
      .send({ redirect_uris: [REDIRECT], client_name: '<script>' });
    clientId = (response.body as { client_id: string }).client_id;
  });

  it('publishes resource and authorization server metadata', async () => {
    const resource = await request(app).get('/.well-known/oauth-protected-resource/mcp');
    const server = await request(app).get('/.well-known/oauth-authorization-server');

    expect(resource.body).toMatchObject({
      resource: `${demoConfig.publicUrl}/mcp`,
      authorization_servers: [demoConfig.publicUrl],
    });
    expect(server.body).toMatchObject({
      issuer: demoConfig.publicUrl,
      code_challenge_methods_supported: ['S256'],
      authorization_response_iss_parameter_supported: true,
    });
  });

  it('refuses to register unsafe redirect URIs', async () => {
    const response = await request(app)
      .post('/register')
      .send({ redirect_uris: ['http://evil.example.com/cb'] });

    expect(response.status).toBe(400);
  });

  it('renders the consent page with escaped values and the redirect origin in the CSP', async () => {
    const response = await request(app).get('/authorize').query(authorizeParams());

    expect(response.status).toBe(200);
    expect(response.text).toContain('&lt;script&gt;');
    expect(response.text).toContain('name="credential.apiKey" type="password"');
    expect(response.headers['content-security-policy']).toContain(
      "form-action 'self' https://client.example.com",
    );
  });

  it('accepts a client ID metadata document', async () => {
    const response = await request(app)
      .get('/authorize')
      .query(authorizeParams({ client_id: CIMD_ID }));

    expect(response.text).toContain('Metadata client');
  });

  it.each([
    { client_id: 'unknown' },
    { client_id: 'https://other.example.com/client.json' },
    { redirect_uri: 'https://evil.example.com/cb' },
  ] as Record<string, string>[])('never redirects for %o', async (override) => {
    const response = await request(app).get('/authorize').query(authorizeParams(override));

    expect(response.status).toBe(400);
    expect(response.headers['location']).toBeUndefined();
  });

  it.each([
    [{ response_type: 'token' }, 'unsupported_response_type'],
    [{ code_challenge_method: 'plain' }, 'invalid_request'],
    [{ resource: 'https://other.example.com/mcp' }, 'invalid_target'],
  ])('redirects with an error for %o', async (override, error) => {
    const response = await request(app).get('/authorize').query(authorizeParams(override));
    const location = new URL(response.headers['location']!);

    expect(location.searchParams.get('error')).toBe(error);
    expect(location.searchParams.get('iss')).toBe(demoConfig.publicUrl);
  });

  it.each([
    [{ master_secret: 'wrong' }, 401],
    [{ grant: 'demo:admin' }, 400],
    [{ 'credential.baseUrl': 'not-a-url' }, 400],
  ])('shows the form again for %o', async (override, status) => {
    const response = await submit(override);

    expect(response.status).toBe(status);
    expect(response.text).toContain('class="error"');
  });

  it.each([
    [401, 'rejected these credentials'],
    [500, 'Could not connect'],
  ])('issues no code if the service answers %i', async (upstream, message) => {
    app = createApp(
      {
        ...demoService,
        verifyCredentials: () =>
          Promise.reject(Object.assign(new Error('internal detail'), { status: upstream })),
      },
      demoConfig,
    );
    const registration = await request(app)
      .post('/register')
      .send({ redirect_uris: [REDIRECT] });
    clientId = (registration.body as { client_id: string }).client_id;

    const response = await submit();

    expect(response.status).toBe(400);
    expect(response.headers['location']).toBeUndefined();
    expect(response.text).toContain(message);
    expect(response.text).not.toContain('internal detail');
  });

  it('gives up if the service does not answer', async () => {
    const silent = { ...demoService, verifyCredentials: () => new Promise(() => {}) };

    await expect(findCredentialProblem(silent, demoCredentials, 1)).resolves.toContain(
      'Could not connect',
    );
  });

  it('exchanges a code once and rotates the refresh token', async () => {
    const code = await obtainCode();

    const first = await exchange(codeGrant(code));
    const replay = await exchange(codeGrant(code));
    const { refresh_token: refreshToken } = first.body as { refresh_token: string };
    const refresh = { grant_type: 'refresh_token', refresh_token: refreshToken };
    const rotated = await exchange(refresh);
    const reused = await exchange(refresh);

    expect(first.body).toMatchObject({ token_type: 'Bearer', scope: 'demo:read' });
    expect(replay.body).toEqual({ error: 'invalid_grant' });
    expect(rotated.status).toBe(200);
    expect(reused.body).toEqual({ error: 'invalid_grant' });
  });

  it('rejects a wrong PKCE verifier, another client and unknown grant types', async () => {
    const code = await obtainCode();

    const wrongVerifier = await exchange({ ...codeGrant(code), code_verifier: 'wrong' });
    const wrongClient = await exchange({ ...codeGrant(code), client_id: 'other' });
    const unknown = await exchange({ grant_type: 'password' });

    expect(wrongVerifier.status).toBe(400);
    expect(wrongClient.status).toBe(400);
    expect(unknown.body).toEqual({ error: 'unsupported_grant_type' });
  });

  it('does not accept a refresh token or code as access token', async () => {
    const code = await obtainCode();
    const tokens = await exchange(codeGrant(code));
    const { refresh_token: refreshToken } = tokens.body as { refresh_token: string };

    for (const token of [code, refreshToken, clientId]) {
      const response = await request(app)
        .get('/api/v1/notes')
        .set('Authorization', `Bearer ${token}`);
      expect(response.status).toBe(401);
    }
  });
});

describe('with allowed targets', () => {
  const allowed = ['https://one.example.com', 'https://two.example.com'];
  const config = { ...demoConfig, allowedTargets: allowed };
  const checking = {
    ...demoService,
    createService: (credentials: typeof demoCredentials) =>
      Object.assign(demoService.createService(credentials), { key: credentials.apiKey }),
    verifyCredentials: (library: object) =>
      (library as { key: string }).key === demoCredentials.apiKey
        ? Promise.resolve()
        : Promise.reject(Object.assign(new Error('no'), { status: 401 })),
  };

  async function login(
    definition: typeof demoService,
    fields: Record<string, string>,
  ): Promise<request.Response> {
    app = createApp(definition, config);
    const registration = await request(app)
      .post('/register')
      .send({ redirect_uris: [REDIRECT] });
    clientId = (registration.body as { client_id: string }).client_id;
    return await request(app)
      .post('/authorize')
      .type('form')
      .send({
        ...authorizeParams(),
        grant: 'demo:read',
        'credential.baseUrl': allowed[1]!,
        'credential.apiKey': demoCredentials.apiKey,
        ...fields,
      });
  }

  it('offers the targets as a choice and asks for no access password', async () => {
    await login(checking, {});

    const page = await request(app).get('/authorize').query(authorizeParams());

    expect(page.text).not.toContain('master_secret');
    expect(page.text).toContain('<select id="baseUrl" name="credential.baseUrl">');
    expect(page.text).toContain(`<option>${allowed[0]!}</option><option>${allowed[1]!}</option>`);
  });

  it('issues a code for an allowed target and a valid key', async () => {
    const response = await login(checking, {});

    expect(response.status).toBe(303);
  });

  it.each([
    [{ 'credential.baseUrl': 'https://evil.example.com' }, 'not allowed'],
    [{ 'credential.apiKey': 'wrong' }, 'rejected'],
  ])('issues no code for %o', async (fields, message) => {
    const response = await login(checking, fields);

    expect(response.status).toBe(400);
    expect(response.text).toContain(message);
    expect(response.headers['location']).toBeUndefined();
  });

  it('never contacts a target that is not listed', async () => {
    let contacted = false;
    const spying = {
      ...checking,
      verifyCredentials: (): Promise<void> => {
        contacted = true;
        return Promise.resolve();
      },
    };

    await login(spying, { 'credential.baseUrl': 'https://evil.example.com' });

    expect(contacted).toBe(false);
  });

  it.each([
    ['accepts every key', (): Promise<void> => Promise.resolve()],
    [
      'fails differently for a wrong key',
      (library: object): Promise<void> =>
        (library as { key: string }).key === demoCredentials.apiKey
          ? Promise.resolve()
          : Promise.reject(new Error('network')),
    ],
  ])('issues no code if the service %s', async (_name, verifyCredentials) => {
    const response = await login({ ...checking, verifyCredentials }, {});

    expect(response.status).toBe(403);
    expect(response.headers['location']).toBeUndefined();
  });

  it('applies the list to tokens for scripts as well', async () => {
    app = createApp(demoService, config);

    const response = await request(app)
      .post('/api/v1/token')
      .send({
        masterSecret: config.masterSecret,
        scopes: ['demo:read'],
        credentials: { ...demoCredentials, baseUrl: 'https://evil.example.com' },
      });

    expect(response.status).toBe(400);
  });

  it('refuses to start if the service has no single target field', () => {
    const credentialFields = {
      ...demoService.credentialFields,
      baseUrl: { label: 'Base URL', secret: false, target: false },
    };

    expect(() => createApp({ ...demoService, credentialFields }, config)).toThrow('target field');
  });
});
