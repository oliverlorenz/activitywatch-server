import type { ServiceDefinition } from '../server/definition.js';
import { credentialFields, credentialsSchema, type Credentials } from './credentials.js';
import { ExampleService } from './library.js';
import { operations } from './operations.js';

const SERVICE_NAME = 'activitywatch';

export const service: ServiceDefinition<Credentials, ExampleService> = {
  name: SERVICE_NAME,
  title: `${SERVICE_NAME} server`,
  credentialsSchema,
  credentialFields,
  createService: (credentials) => ExampleService.createInstance(credentials),
  operations,
};
