import { createHash, randomBytes, timingSafeEqual } from 'node:crypto';

export const SESSION_COOKIE = 'lazo_staff';
const SESSION_MS = 12 * 60 * 60 * 1000;
const DEMO_SESSION_MS = 2 * 60 * 60 * 1000;

/**
 * "staff" may do everything; "demo" is the published judges' access (ADR 0022): it can see the
 * console, register people and handle requests, but not change what others rely on or spend AI.
 */
export type StaffRole = 'staff' | 'demo';

/**
 * Staff sign in with the shelter's passcode and get an HttpOnly, SameSite=Strict cookie. Sessions
 * live in memory: a restart signs everyone out, which is acceptable for a field deployment.
 */
export class StaffSessions {
  private readonly sessions = new Map<string, { readonly expires: number; readonly role: StaffRole }>();
  private readonly passcodeDigest: Buffer | undefined;
  private readonly demoDigest: Buffer | undefined;

  constructor(
    passcode: string | undefined,
    private readonly now: () => number = Date.now,
    demoPasscode?: string,
  ) {
    this.passcodeDigest = passcode !== undefined && passcode.length >= 8 ? digest(passcode) : undefined;
    // A demo passcode only exists next to a real one, and never equals it.
    this.demoDigest =
      this.passcodeDigest !== undefined &&
      demoPasscode !== undefined &&
      demoPasscode.length >= 8 &&
      demoPasscode !== passcode
        ? digest(demoPasscode)
        : undefined;
  }

  /** Whether the published demo access is on. */
  get demoEnabled(): boolean {
    return this.demoDigest !== undefined;
  }

  /** Staff features are off when no passcode (of at least 8 characters) is configured. */
  get enabled(): boolean {
    return this.passcodeDigest !== undefined;
  }

  signIn(passcode: string): string | undefined {
    if (this.passcodeDigest === undefined) return undefined;
    const given = digest(passcode);
    const role: StaffRole | undefined = timingSafeEqual(given, this.passcodeDigest)
      ? 'staff'
      : this.demoDigest !== undefined && timingSafeEqual(given, this.demoDigest)
        ? 'demo'
        : undefined;
    if (role === undefined) return undefined;
    const token = randomBytes(32).toString('base64url');
    this.sessions.set(token, {
      expires: this.now() + (role === 'demo' ? DEMO_SESSION_MS : SESSION_MS),
      role,
    });
    return token;
  }

  /** The role of a live session, or undefined when there is none. */
  roleOf(token: string | undefined): StaffRole | undefined {
    if (token === undefined) return undefined;
    const session = this.sessions.get(token);
    if (session === undefined) return undefined;
    if (session.expires <= this.now()) {
      this.sessions.delete(token);
      return undefined;
    }
    return session.role;
  }

  isValid(token: string | undefined): boolean {
    return this.roleOf(token) !== undefined;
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
