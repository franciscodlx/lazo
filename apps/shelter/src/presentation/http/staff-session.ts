import { createHash, randomBytes, timingSafeEqual } from 'node:crypto';

export const SESSION_COOKIE = 'lazo_staff';
const SESSION_MS = 12 * 60 * 60 * 1000;

/**
 * Staff sign in with the shelter's passcode and get an HttpOnly, SameSite=Strict cookie. Sessions
 * live in memory: a restart signs everyone out, which is acceptable for a field deployment.
 */
export class StaffSessions {
  private readonly sessions = new Map<string, number>();
  private readonly passcodeDigest: Buffer | undefined;

  constructor(
    passcode: string | undefined,
    private readonly now: () => number = Date.now,
  ) {
    this.passcodeDigest = passcode !== undefined && passcode.length >= 8 ? digest(passcode) : undefined;
  }

  /** Staff features are off when no passcode (of at least 8 characters) is configured. */
  get enabled(): boolean {
    return this.passcodeDigest !== undefined;
  }

  signIn(passcode: string): string | undefined {
    if (this.passcodeDigest === undefined || !timingSafeEqual(digest(passcode), this.passcodeDigest))
      return undefined;
    const token = randomBytes(32).toString('base64url');
    this.sessions.set(token, this.now() + SESSION_MS);
    return token;
  }

  isValid(token: string | undefined): boolean {
    if (token === undefined) return false;
    const expires = this.sessions.get(token);
    if (expires === undefined) return false;
    if (expires <= this.now()) {
      this.sessions.delete(token);
      return false;
    }
    return true;
  }

  signOut(token: string | undefined): void {
    if (token !== undefined) this.sessions.delete(token);
  }
}

function digest(text: string): Buffer {
  return createHash('sha256').update(text, 'utf8').digest();
}

/** Reads one cookie without a dependency. */
export function readCookie(header: string | undefined, name: string): string | undefined {
  if (header === undefined) return undefined;
  for (const part of header.split(';')) {
    const [key, ...rest] = part.trim().split('=');
    if (key === name) return rest.join('=');
  }
  return undefined;
}
