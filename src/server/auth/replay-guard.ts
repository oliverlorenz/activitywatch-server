/**
 * Remembers redeemed codes and refresh tokens. In memory on purpose: the server
 * stays stateless otherwise. After a restart, or with several instances, a token
 * can be redeemed once more until it expires.
 */
export class ReplayGuard {
  private readonly used = new Map<string, number>();

  /** Returns false if the id was already consumed. */
  public consume(id: string, expiresAt: number): boolean {
    this.removeExpired();
    if (this.used.has(id)) return false;
    this.used.set(id, expiresAt);
    return true;
  }

  private removeExpired(): void {
    const now = Date.now() / 1000;
    for (const [id, expiresAt] of this.used) {
      if (expiresAt < now) this.used.delete(id);
    }
  }
}
