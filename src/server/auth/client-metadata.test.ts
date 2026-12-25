import { describe, expect, it } from 'vitest';
import { fetchClientMetadata, isPrivateAddress, parseClientMetadata } from './client-metadata.js';
import { isAllowedRedirectUri, matchesRedirectUri } from './redirect-uri.js';
import { ReplayGuard } from './replay-guard.js';

const ID = 'https://client.example.com/client.json';

describe('client ID metadata documents', () => {
  it.each(['127.0.0.1', '10.1.2.3', '192.168.0.1', '169.254.169.254', '::1', '::ffff:10.0.0.1'])(
    'treats %s as private',
    (address) => {
      expect(isPrivateAddress(address)).toBe(true);
    },
  );

  it('treats a public address as public', () => {
    expect(isPrivateAddress('93.184.216.34')).toBe(false);
  });

  it.each([
    'http://client.example.com/c.json',
    'https://client.example.com/',
    'https://127.0.0.1/c.json',
    'https://[::1]/c.json',
  ])('refuses to fetch %s', async (url) => {
    await expect(fetchClientMetadata(url)).rejects.toThrow('https URL');
  });

  it('refuses a host name resolving to a private address', async () => {
    await expect(fetchClientMetadata('https://localhost/c.json')).rejects.toThrow('private');
  });

  it('reads a valid document', () => {
    const body = JSON.stringify({
      client_id: ID,
      client_name: 'Client',
      redirect_uris: ['https://client.example.com/cb'],
    });

    expect(parseClientMetadata(ID, body).clientName).toBe('Client');
  });

  it('rejects a document for another client_id', () => {
    const body = JSON.stringify({
      client_id: 'https://other.example.com/c.json',
      client_name: 'Client',
      redirect_uris: ['https://client.example.com/cb'],
    });

    expect(() => parseClientMetadata(ID, body)).toThrow('does not match');
  });
});

describe('redirect URIs', () => {
  it('allows https and loopback http only', () => {
    expect(isAllowedRedirectUri('https://a.example.com/cb')).toBe(true);
    expect(isAllowedRedirectUri('http://127.0.0.1:1234/cb')).toBe(true);
    expect(isAllowedRedirectUri('http://a.example.com/cb')).toBe(false);
    expect(isAllowedRedirectUri('javascript:alert(1)')).toBe(false);
    expect(isAllowedRedirectUri('nonsense')).toBe(false);
  });

  it('ignores the port for loopback redirects only', () => {
    expect(matchesRedirectUri(['http://localhost/cb'], 'http://localhost:5000/cb')).toBe(true);
    expect(matchesRedirectUri(['http://localhost/cb'], 'http://localhost:5000/x')).toBe(false);
    expect(matchesRedirectUri(['https://a.example.com/cb'], 'https://a.example.com:1/cb')).toBe(
      false,
    );
  });
});

describe('ReplayGuard', () => {
  it('consumes an id once and forgets expired ones', () => {
    const guard = new ReplayGuard();

    expect(guard.consume('a', Date.now() / 1000 + 60)).toBe(true);
    expect(guard.consume('a', Date.now() / 1000 + 60)).toBe(false);
    expect(guard.consume('b', 1)).toBe(true);
    expect(guard.consume('b', 1)).toBe(true);
  });
});
