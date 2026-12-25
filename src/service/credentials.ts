import { z } from 'zod';
import type { CredentialField } from '../server/definition.js';

// Values arrive as strings from headers and the consent form: use z.coerce for numbers.
export const credentialsSchema = z.strictObject({
  baseUrl: z.url(),
  token: z.string().min(1),
});

export type Credentials = z.infer<typeof credentialsSchema>;

export const credentialFields: Record<keyof Credentials, CredentialField> = {
  baseUrl: { label: 'Base URL', secret: false },
  token: { label: 'API token', secret: true },
};
