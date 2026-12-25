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
  createService: (credentials) => ActivityWatchClient.createInstance(credentials),
  operations,
};
