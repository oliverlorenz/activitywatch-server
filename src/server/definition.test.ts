import { describe, expect, it } from 'vitest';
import { loadConfig } from './config.js';
import { demoService } from './demo.mocks.js';
import { assertValidDefinition } from './definition.js';

const [first] = demoService.operations;

describe('assertValidDefinition', () => {
  it.each([
    [[first!, first!], 'Duplicate operation name'],
    [[first!, { ...first!, name: 'other' }], 'Duplicate route'],
    [[{ ...first!, defaultFields: [] }], 'defaultFields'],
    [[{ ...first!, path: '/notes/:noteId' }], 'noteId'],
  ])('rejects broken operations (%#)', (operations, message) => {
    expect(() => assertValidDefinition({ ...demoService, operations })).toThrow(message);
  });
});

describe('loadConfig', () => {
  const env = {
    PUBLIC_URL: 'https://server.example.com/',
    JWT_SECRET: 'jwt-secret-0123456789',
    TOKEN_MASTER_SECRET: 'master-secret-0123456789',
  };

  it('normalises the public URL to its origin', () => {
    expect(loadConfig(env)).toMatchObject({
      port: 3000,
      publicUrl: 'https://server.example.com',
    });
  });

  it.each([
    ['', ''],
    ['/', ''],
    ['nextcloud/', '/nextcloud'],
    ['/apps/nextcloud', '/apps/nextcloud'],
  ])('normalises BASE_PATH "%s"', (input, expected) => {
    expect(loadConfig({ ...env, BASE_PATH: input }).basePath).toBe(expected);
  });

  it('reads FIXED_CREDENTIALS', () => {
    const value = '{"baseUrl":"https://fixed.example.com"}';

    expect(loadConfig({ ...env, FIXED_CREDENTIALS: value }).fixedCredentials).toEqual({
      baseUrl: 'https://fixed.example.com',
    });
  });

  it.each([
    [{ FIXED_CREDENTIALS: 'nope' }, 'FIXED_CREDENTIALS'],
    [{ BASE_PATH: '/a/:id' }, 'BASE_PATH'],
    [{ BASE_PATH: '/a//b' }, 'BASE_PATH'],
    [{ PUBLIC_URL: 'http://server.example.com' }, 'https'],
    [{ PUBLIC_URL: 'https://server.example.com/path' }, 'origin'],
    [{ JWT_SECRET: 'short' }, 'at least'],
    [{ TOKEN_MASTER_SECRET: '' }, 'Missing'],
  ])('rejects %o', (override, message) => {
    expect(() => loadConfig({ ...env, ...override })).toThrow(message);
  });
});
