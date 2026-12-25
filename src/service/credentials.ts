import { z } from 'zod';
import type { CredentialField } from '../server/definition.js';

export const credentialsSchema = z.strictObject({
  baseUrl: z.url({ protocol: /^https?$/ }),
  /** Only aw-server-rust supports API keys. */
  apiKey: z.string().min(1).optional(),
});

export type Credentials = z.infer<typeof credentialsSchema>;

export const credentialFields: Record<keyof Credentials, CredentialField> = {
  baseUrl: {
    label: 'ActivityWatch URL, without /api (e.g. http://host:5600)',
    secret: false,
    target: true,
  },
  apiKey: { label: 'API key (required if your server asks for one)', secret: true, target: false },
};
