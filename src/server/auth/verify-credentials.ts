import type { ServiceDefinition } from '../definition.js';

const TIMEOUT_MS = 10_000;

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
      ? 'The service rejected these credentials.'
      : 'Could not connect with these credentials. Check the address and try again.';
  } finally {
    clearTimeout(timer);
  }
}
