import { randomBytes } from 'node:crypto';
import type { CredentialField, ServiceDefinition } from '../definition.js';

const TIMEOUT_MS = 10_000;
const REJECTED = 'The service rejected these credentials.';

/**
 * Returns why the credentials do not work, or undefined if they do. The library's own
 * message is not shown: it may contain internal addresses or parts of the credentials.
 */
export async function findCredentialProblem<C extends Record<string, unknown>, S>(
  definition: ServiceDefinition<C, S>,
  credentials: C,
  timeoutMs = TIMEOUT_MS,
): Promise<string | undefined> {
  let timer: NodeJS.Timeout | undefined;
  const timeout = new Promise<never>((_resolve, reject) => {
    timer = setTimeout(reject, timeoutMs, new Error('Credential check timed out'));
  });
  try {
    await Promise.race([
      (async (): Promise<unknown> =>
        await definition.verifyCredentials(definition.createService(credentials)))(),
      timeout,
    ]);
    return undefined;
  } catch (error) {
    const status = (error as { status?: number } | undefined)?.status;
    return status === 401 || status === 403
      ? REJECTED
      : 'Could not connect with these credentials. Check the address and try again.';
  } finally {
    clearTimeout(timer);
  }
}

/**
 * Without an access password the upstream service is the only gate. Proves that it
 * turns away wrong secrets, so that not just any input gets a token.
 */
export async function acceptsAnySecret<C extends Record<string, unknown>, S>(
  definition: ServiceDefinition<C, S>,
  credentials: C,
): Promise<boolean> {
  const wrong = Object.fromEntries(
    Object.entries<CredentialField>(definition.credentialFields)
      .filter(([, field]) => field.secret)
      .map(([name]) => [name, randomBytes(32).toString('base64url')]),
  );
  // Only an explicit rejection counts: a network error must not open the door.
  return (await findCredentialProblem(definition, { ...credentials, ...wrong })) !== REJECTED;
}
