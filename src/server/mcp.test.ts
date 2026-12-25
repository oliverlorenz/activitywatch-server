import type { Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import {
  auth,
  Client,
  StreamableHTTPClientTransport,
  type OAuthClientProvider,
} from '@modelcontextprotocol/client';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createApp } from './app.js';
import type { Config } from './config.js';
import { demoConfig, demoCredentials, demoService } from './demo.mocks.js';

let server: Server;
let config: Config;
let base: string;

async function issueToken(scopes: string[], credentials?: object): Promise<string> {
  const response = await fetch(`${base}/api/v1/token`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ masterSecret: config.masterSecret, scopes, credentials }),
  });
  return ((await response.json()) as { token: string }).token;
}

async function connect(accessToken: string): Promise<Client> {
  const client = new Client({ name: 'test', version: '1' });
  await client.connect(
    new StreamableHTTPClientTransport(new URL(`${base}/mcp`), {
      requestInit: { headers: { Authorization: `Bearer ${accessToken}` } },
    }),
  );
  return client;
}

/** Plays the browser: opens the consent page and submits it like the user would. */
async function approve(authorizationUrl: URL): Promise<URL> {
  const html = await (await fetch(authorizationUrl)).text();
  const body = new URLSearchParams();
  for (const [, name, value] of html.matchAll(/type="hidden" name="(\w+)" value="([^"]*)"/g)) {
    body.set(name!, value!.replaceAll('&amp;', '&'));
  }
  body.set('master_secret', config.masterSecret);
  body.set('credential.baseUrl', demoCredentials.baseUrl);
  body.set('credential.apiKey', demoCredentials.apiKey);
  body.set('grant', 'demo:read');
  const response = await fetch(`${base}/authorize`, {
    method: 'POST',
    body,
    redirect: 'manual',
  });
  return new URL(response.headers.get('location')!);
}

describe.each(['', '/apps/demo'])('MCP endpoint with base path "%s"', (basePath) => {
  beforeAll(async () => {
    const probe = createApp(demoService, demoConfig).listen(0);
    const { port } = probe.address() as AddressInfo;
    await new Promise((resolve) => probe.close(resolve));
    config = { ...demoConfig, basePath, publicUrl: `http://localhost:${String(port)}` };
    base = `${config.publicUrl}${basePath}`;
    server = createApp(demoService, config).listen(port);
  });

  afterAll(() => {
    server.close();
  });

  it('offers only the tools the scopes allow', async () => {
    const reader = await connect(await issueToken(['demo:read'], demoCredentials));

    const { tools } = await reader.listTools();

    expect(tools.map((tool) => tool.name).sort()).toEqual([
      'notes_dump',
      'notes_get',
      'notes_list',
    ]);
    await reader.close();
  });

  it('returns lists as TSV and single items as JSON', async () => {
    const client = await connect(await issueToken(['demo:read'], demoCredentials));

    const list = await client.callTool({ name: 'notes_list', arguments: {} });
    const single = await client.callTool({
      name: 'notes_get',
      arguments: { id: '1', fields: ['owner'] },
    });
    const missing = await client.callTool({ name: 'notes_get', arguments: { id: '2' } });

    expect(list.content).toEqual([
      { type: 'text', text: 'id\ttext\n1\tline one from https://notes.example.com' },
    ]);
    expect(single.content).toEqual([{ type: 'text', text: '{"owner":"me"}' }]);
    expect(missing.isError).toBe(true);
    await client.close();
  });

  it('refuses oversized responses and narrows free-form ones by fields', async () => {
    const client = await connect(await issueToken(['demo:read'], demoCredentials));

    const large = await client.callTool({ name: 'notes_dump', arguments: { size: 60_000 } });
    const narrowed = await client.callTool({
      name: 'notes_dump',
      arguments: { size: 60_000, fields: ['nested'] },
    });

    expect(large.isError).toBe(true);
    expect(narrowed.content).toEqual([{ type: 'text', text: '{"nested":{"a":1}}' }]);
    await client.close();
  });

  it('reports a token without credentials as a tool error', async () => {
    const client = await connect(await issueToken(['demo:read']));

    const result = await client.callTool({ name: 'notes_list', arguments: {} });

    expect(result.isError).toBe(true);
    await client.close();
  });

  it('works with the official client OAuth flow from discovery to tool call', async () => {
    const state: Record<string, unknown> = {};
    const provider: OAuthClientProvider = {
      redirectUrl: 'http://localhost:9999/callback',
      clientMetadata: {
        client_name: 'Test client',
        redirect_uris: ['http://localhost:9999/callback'],
      },
      clientInformation: () => state['client'] as never,
      saveClientInformation: (value) => void (state['client'] = value),
      tokens: () => state['tokens'] as never,
      saveTokens: (value) => void (state['tokens'] = value),
      saveCodeVerifier: (value) => void (state['verifier'] = value),
      codeVerifier: () => state['verifier'] as string,
      redirectToAuthorization: (url) => void (state['authorizationUrl'] = url),
    };
    const serverUrl = `${base}/mcp`;

    expect(await auth(provider, { serverUrl })).toBe('REDIRECT');
    const callback = await approve(state['authorizationUrl'] as URL);
    const result = await auth(provider, {
      serverUrl,
      authorizationCode: callback.searchParams.get('code')!,
      iss: callback.searchParams.get('iss')!,
    });

    expect(result).toBe('AUTHORIZED');
    const tokens = state['tokens'] as { access_token: string };
    const client = await connect(tokens.access_token);
    const list = await client.callTool({ name: 'notes_list', arguments: {} });
    expect(JSON.stringify(list.content)).toContain('notes.example.com');
    await client.close();
  });
});
