import { describe, expect, it } from 'vitest';
import { definePublicFacts } from '../../src/domain/public-facts.ts';
import { RateLimiter } from '../../src/presentation/http/rate-limit.ts';
import { readCookie, StaffSessions } from '../../src/presentation/http/staff-session.ts';

describe('RateLimiter', () => {
  it('allows up to the limit per window and per key, then resets', () => {
    let now = 0;
    const limiter = new RateLimiter(2, 1000, () => now);
    expect([limiter.take('a'), limiter.take('a'), limiter.take('a')]).toEqual([true, true, false]);
    expect(limiter.take('b')).toBe(true);
    now = 1000;
    expect(limiter.take('a')).toBe(true);
  });

  it('forgets old windows when it holds many keys', () => {
    let now = 0;
    const limiter = new RateLimiter(1, 10, () => now);
    for (let i = 0; i <= 10_001; i++) limiter.take(`k${i}`);
    now = 100;
    expect(limiter.take('k1')).toBe(true);
  });
});

describe('StaffSessions', () => {
  it('signs in with the passcode only, and expires sessions', () => {
    let now = 0;
    const sessions = new StaffSessions('long-enough-passcode', () => now);
    expect(sessions.signIn('wrong')).toBeUndefined();
    const token = sessions.signIn('long-enough-passcode');
    expect(sessions.isValid(token)).toBe(true);
    expect(sessions.isValid('other')).toBe(false);
    expect(sessions.isValid(undefined)).toBe(false);
    now = 13 * 60 * 60 * 1000;
    expect(sessions.isValid(token)).toBe(false);
  });

  it('refuses short passcodes and signs out', () => {
    expect(new StaffSessions('short').enabled).toBe(false);
    const sessions = new StaffSessions('long-enough-passcode');
    const token = sessions.signIn('long-enough-passcode');
    sessions.signOut(token);
    sessions.signOut(undefined);
    expect(sessions.isValid(token)).toBe(false);
  });

  it('gives the demo passcode a limited, shorter session (ADR 0022)', () => {
    let now = 0;
    const sessions = new StaffSessions('long-enough-passcode', () => now, 'judges-demo-code');
    expect(sessions.demoEnabled).toBe(true);
    const staff = sessions.signIn('long-enough-passcode');
    const demo = sessions.signIn('judges-demo-code');
    expect(sessions.roleOf(staff)).toBe('staff');
    expect(sessions.roleOf(demo)).toBe('demo');
    now = 3 * 60 * 60 * 1000;
    expect(sessions.roleOf(demo)).toBeUndefined();
    expect(sessions.roleOf(staff)).toBe('staff');
  });

  it('has no demo access without a real passcode, or with the same one', () => {
    expect(new StaffSessions(undefined, Date.now, 'judges-demo-code').demoEnabled).toBe(false);
    expect(new StaffSessions('long-enough-passcode', Date.now, 'short').demoEnabled).toBe(false);
    const same = new StaffSessions('long-enough-passcode', Date.now, 'long-enough-passcode');
    expect(same.demoEnabled).toBe(false);
    expect(same.roleOf(same.signIn('long-enough-passcode'))).toBe('staff');
  });

  it('reads one cookie', () => {
    expect(readCookie('a=1; lazo_staff=abc=def; b=2', 'lazo_staff')).toBe('abc=def');
    expect(readCookie(undefined, 'x')).toBeUndefined();
    expect(readCookie('a=1', 'x')).toBeUndefined();
  });
});

describe('definePublicFacts', () => {
  const now = new Date();
  const base = { address: 'Gym B', hours: '24h', services: [], needs: [], doNotBring: [] };

  it('trims, drops blanks and duplicates', () => {
    const facts = definePublicFacts({ ...base, needs: [' Water ', 'Water', ''] }, now);
    expect(facts.ok && facts.value.needs).toEqual(['Water']);
  });

  it('validates the address, lengths and list sizes', () => {
    expect(definePublicFacts({ ...base, address: ' ' }, now)).toEqual({
      ok: false,
      error: 'address_required',
    });
    expect(definePublicFacts({ ...base, hours: 'x'.repeat(161) }, now)).toEqual({
      ok: false,
      error: 'text_too_long',
    });
    expect(definePublicFacts({ ...base, needs: ['x'.repeat(61)] }, now)).toEqual({
      ok: false,
      error: 'text_too_long',
    });
    const many = Array.from({ length: 13 }, (_, i) => `item ${i}`);
    expect(definePublicFacts({ ...base, services: many }, now)).toEqual({
      ok: false,
      error: 'too_many_items',
    });
  });
});
