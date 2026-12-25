import type express from 'express';
import request from 'supertest';
import { beforeEach, describe, expect, it } from 'vitest';
import { createApp } from './app.js';
import { demoConfig, demoCredentials, demoService } from './demo.mocks.js';

let app: express.Application;

async function token(body: object = {}): Promise<string> {
  const response = await request(app)
    .post('/api/v1/token')
    .send({
      masterSecret: demoConfig.masterSecret,
      scopes: ['demo:read', 'demo:write'],
      credentials: demoCredentials,
      ...body,
    });
  return `Bearer ${(response.body as { token: string }).token}`;
}

describe('REST API', () => {
  beforeEach(() => {
    app = createApp(demoService, demoConfig);
  });

  it('serves health, version, docs and redirects the root', async () => {
    expect((await request(app).get('/health')).status).toBe(200);
    expect((await request(app).get('/version')).body).toHaveProperty('version');
    expect((await request(app).get('/docs/')).status).toBe(200);
    expect((await request(app).get('/')).headers['location']).toBe('/docs');
    expect((await request(app).get('/nope')).status).toBe(404);
  });

  it('returns only the default fields of a list', async () => {
    const response = await request(app)
      .get('/api/v1/notes?limit=5')
      .set('Authorization', await token());

    expect(response.status).toBe(200);
    expect(Object.keys((response.body as { items: object[] }).items[0]!)).toEqual(['id', 'text']);
  });

  it('returns the requested fields of a single item', async () => {
    const response = await request(app)
      .get('/api/v1/notes/1?fields=owner,unknown')
      .set('Authorization', await token());

    expect(response.body).toEqual({ owner: 'me' });
  });

  it('answers 404 for a missing item', async () => {
    const response = await request(app)
      .get('/api/v1/notes/2')
      .set('Authorization', await token());

    expect(response.status).toBe(404);
  });

  it('answers 400 for invalid input', async () => {
    const response = await request(app)
      .put('/api/v1/notes/1')
      .set('Authorization', await token())
      .send({});

    expect(response.status).toBe(400);
  });

  it('accepts body input together with path parameters', async () => {
    const response = await request(app)
      .put('/api/v1/notes/1')
      .set('Authorization', await token())
      .send({ text: 'new' });

    expect(response.body).toEqual({ id: '1' });
  });

  it('rejects a missing and a broken token with a discovery hint', async () => {
    const missing = await request(app).get('/api/v1/notes');
    const broken = await request(app).get('/api/v1/notes').set('Authorization', 'Bearer x');

    expect(missing.status).toBe(401);
    expect(missing.headers['www-authenticate']).toContain('oauth-protected-resource/mcp');
    expect(broken.headers['www-authenticate']).toContain('invalid_token');
  });

  it('returns a free-form result unchanged and prefers the static route', async () => {
    const response = await request(app)
      .get('/api/v1/notes/dump')
      .set('Authorization', await token());

    expect(response.body).toEqual({ blob: 'x', nested: { a: 1 } });
  });

  it.each([
    [400, 400],
    [409, 409],
    [401, 502],
    [500, 502],
  ])('maps an upstream %i to %i', async (upstream, status) => {
    const response = await request(app)
      .get(`/api/v1/notes/dump?fail=${String(upstream)}`)
      .set('Authorization', await token());

    expect(response.status).toBe(status);
    expect(response.body).toEqual({ error: 'upstream' });
  });

  it('enforces scopes', async () => {
    const response = await request(app)
      .put('/api/v1/notes/1')
      .set('Authorization', await token({ scopes: ['demo:read'] }))
      .send({ text: 'new' });

    expect(response.status).toBe(403);
  });

  it('prefers credential headers over the token', async () => {
    const response = await request(app)
      .get('/api/v1/notes')
      .set('Authorization', await token())
      .set('x-demo-base-url', 'https://other.example.com')
      .set('x-demo-api-key', 'k');

    expect(JSON.stringify(response.body)).toContain('other.example.com');
  });

  it('answers 400 without credentials', async () => {
    const response = await request(app)
      .get('/api/v1/notes')
      .set('Authorization', await token({ credentials: undefined }));

    expect(response.status).toBe(400);
  });

  it('refuses to issue tokens for wrong secrets or unknown scopes', async () => {
    const body = { masterSecret: 'wrong', scopes: ['demo:read'] };

    expect((await request(app).post('/api/v1/token').send(body)).status).toBe(401);
    expect(
      (
        await request(app)
          .post('/api/v1/token')
          .send({ ...body, scopes: ['x'] })
      ).status,
    ).toBe(400);
  });

  it('documents every operation in OpenAPI', async () => {
    const response = await request(app).get('/docs/swagger-ui-init.js');

    expect(response.text).toContain('notes_list');
    expect(response.text).toContain('/notes/{id}');
    expect(response.text).toContain('x-demo-api-key');
  });

  it('rejects malformed JSON', async () => {
    const response = await request(app)
      .post('/api/v1/token')
      .set('Content-Type', 'application/json')
      .send('{');

    expect(response.status).toBe(400);
  });
});

describe('with a base path', () => {
  const config = { ...demoConfig, basePath: '/apps/demo' };

  beforeEach(() => {
    app = createApp(demoService, config);
  });

  it('serves every route below the base path only', async () => {
    expect((await request(app).get('/apps/demo/health')).status).toBe(200);
    expect((await request(app).get('/health')).status).toBe(404);
    expect((await request(app).get('/apps/demo')).headers['location']).toBe('/apps/demo/docs');
    expect((await request(app).get('/apps/demo/docs/swagger-ui-init.js')).text).toContain(
      '/apps/demo/api/v1',
    );
  });

  it('serves discovery at the host root and points to it', async () => {
    const challenge = await request(app).get('/apps/demo/api/v1/notes');
    const server = await request(app).get('/.well-known/oauth-authorization-server/apps/demo');

    expect(challenge.headers['www-authenticate']).toContain(
      '/.well-known/oauth-protected-resource/apps/demo/mcp',
    );
    expect(server.body).toMatchObject({
      issuer: `${config.publicUrl}/apps/demo`,
      token_endpoint: `${config.publicUrl}/apps/demo/token`,
    });
  });
});
