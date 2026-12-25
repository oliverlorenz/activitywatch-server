import { hkdfSync, randomUUID } from 'node:crypto';
import { EncryptJWT, jwtDecrypt } from 'jose';
import { z } from 'zod';

/**
 * Every token is an encrypted JWT (JWE, `dir` + `A256GCM`), so the server needs no
 * database and embedded credentials are never readable by the token holder. The
 * `use` claim keeps e.g. a refresh token from being accepted as an access token.
 */
const ALG = 'dir';
const ENC = 'A256GCM';

const credentials = z.record(z.string(), z.unknown());
const scopes = z.array(z.string());

const tokenSchemas = {
  access: z.object({ sub: z.string(), scopes, credentials: credentials.optional() }),
  refresh: z.object({ clientId: z.string(), scopes, credentials }),
  code: z.object({
    clientId: z.string(),
    redirectUri: z.string(),
    codeChallenge: z.string(),
    scopes,
    credentials,
  }),
  client: z.object({ redirectUris: z.array(z.string()), clientName: z.string() }),
};

export type TokenUse = keyof typeof tokenSchemas;
export type TokenClaims<U extends TokenUse> = z.output<(typeof tokenSchemas)[U]>;
export type OpenedToken<U extends TokenUse> = TokenClaims<U> & { id: string; expiresAt: number };

export class TokenCodec {
  constructor(
    secret: string,
    serviceName: string,
    private readonly audience: string,
  ) {
    this.key = new Uint8Array(
      hkdfSync('sha256', secret, '', `${serviceName} token encryption v1`, 32),
    );
  }

  private readonly key: Uint8Array;

  /** `expiresAt` is in seconds since epoch. */
  public async seal<U extends TokenUse>(
    use: U,
    claims: TokenClaims<U>,
    expiresAt: number,
  ): Promise<string> {
    return await new EncryptJWT({ ...claims, use })
      .setProtectedHeader({ alg: ALG, enc: ENC })
      .setJti(randomUUID())
      .setIssuedAt()
      .setAudience(this.audience)
      .setExpirationTime(expiresAt)
      .encrypt(this.key);
  }

  /** Throws on any invalid, tampered, expired or wrongly used token. */
  public async open<U extends TokenUse>(use: U, token: string): Promise<OpenedToken<U>> {
    const { payload } = await jwtDecrypt(token, this.key, {
      audience: this.audience,
      keyManagementAlgorithms: [ALG],
      contentEncryptionAlgorithms: [ENC],
      requiredClaims: ['exp', 'jti'],
    });
    if (payload['use'] !== use) throw new Error('Wrong token use');
    const claims = tokenSchemas[use].parse(payload) as TokenClaims<U>;
    return { ...claims, id: String(payload.jti), expiresAt: Number(payload.exp) };
  }
}

export function secondsFromNow(seconds: number): number {
  return Math.floor(Date.now() / 1000) + seconds;
}
