import { ActivityWatchClient } from '@oliverlorenz/lib-activitywatch';
import type { ServiceDefinition } from '../server/definition.js';
import { credentialFields, credentialsSchema, type Credentials } from './credentials.js';
import { operations } from './operations.js';

const SERVICE_NAME = 'activitywatch';

export const service: ServiceDefinition<Credentials, ActivityWatchClient> = {
  name: SERVICE_NAME,
  title: 'ActivityWatch server',
  credentialsSchema,
  credentialFields,
  // A redirect could lead anywhere, past the list of allowed servers.
  createService: (credentials) =>
    ActivityWatchClient.createInstance({
      ...credentials,
      fetch: (input, init) => fetch(input, { ...init, redirect: 'error' }),
    }),
  // Not /info: ActivityWatch answers that without an API key.
  verifyCredentials: (client) => client.buckets.getBucketsOrFail(),
  operations,
};
