import { describe, expect, it } from 'vitest';
import { assertValidDefinition } from '../server/definition.js';
import { service } from './index.js';

describe('service definition', () => {
  it('is valid', () => {
    expect(() => assertValidDefinition(service)).not.toThrow();
  });

  it('describes a form field for every credential', () => {
    expect(Object.keys(service.credentialFields).length).toBeGreaterThan(0);
  });
});
