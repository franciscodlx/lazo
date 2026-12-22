import { describe, expect, it } from 'vitest';
import {
  generateKeyPair,
  KeySuccessionSchema,
  ShelterIdentitySchema,
  followSuccession,
  succeed,
} from '../src/index.ts';

const at = new Date('2026-12-22T10:00:00Z');

async function chainOf(length: number) {
  const keys = [await generateKeyPair()];
  const links = [];
  for (let i = 0; i < length; i++) {
    const next = await generateKeyPair();
    const prev = keys[keys.length - 1];
    if (prev === undefined) throw new Error('no key');
    links.push(await succeed(prev, 'albergue-norte', next, at));
    keys.push(next);
  }
  return { keys, links };
}

const trusted = (k: { keyId: string; publicKey: { kty: 'OKP'; crv: 'Ed25519'; x: string } }) => ({
  keyId: k.keyId,
  publicKey: k.publicKey,
});

describe('key succession', () => {
  it('follows two rotations from the pinned key to the key an answer carries', async () => {
    const { keys, links } = await chainOf(2);
    const [first, , last] = keys;
    if (first === undefined || last === undefined) throw new Error('keys');
    const outcome = await followSuccession(trusted(first), 'albergue-norte', links, last.keyId);
    expect(outcome).toEqual({ ok: true, key: trusted(last), hops: 2 });
    for (const link of links) expect(KeySuccessionSchema.safeParse(link).success).toBe(true);
  });

  it('needs no chain when the answer carries the pinned key', async () => {
    const { keys } = await chainOf(0);
    const [only] = keys;
    if (only === undefined) throw new Error('keys');
    expect(await followSuccession(trusted(only), 'albergue-norte', [], only.keyId)).toMatchObject({
      ok: true,
      hops: 0,
    });
  });

  it('refuses a key no statement leads to', async () => {
    const { keys, links } = await chainOf(1);
    const stranger = await generateKeyPair();
    const [first] = keys;
    if (first === undefined) throw new Error('keys');
    expect(await followSuccession(trusted(first), 'albergue-norte', links, stranger.keyId)).toEqual({
      ok: false,
      reason: 'no_chain',
    });
  });

  it('refuses a statement not signed by the key it replaces (an attacker naming their own key)', async () => {
    const { keys } = await chainOf(0);
    const attacker = await generateKeyPair();
    const [first] = keys;
    if (first === undefined) throw new Error('keys');
    const forged = await succeed(attacker, 'albergue-norte', attacker, at);
    const tampered = { ...forged, payload: { ...forged.payload, fromKeyId: first.keyId } };
    expect(await followSuccession(trusted(first), 'albergue-norte', [tampered], attacker.keyId)).toEqual({
      ok: false,
      reason: 'broken_chain',
    });
  });

  it('refuses a statement made for another place', async () => {
    const { keys } = await chainOf(0);
    const [first] = keys;
    const next = await generateKeyPair();
    if (first === undefined) throw new Error('keys');
    const link = await succeed(first, 'hospital-sur', next, at);
    expect(await followSuccession(trusted(first), 'albergue-norte', [link], next.keyId)).toEqual({
      ok: false,
      reason: 'broken_chain',
    });
  });

  it('refuses a statement whose key id does not match the key it names', async () => {
    const { keys } = await chainOf(0);
    const [first] = keys;
    const next = await generateKeyPair();
    const other = await generateKeyPair();
    if (first === undefined) throw new Error('keys');
    const link = await succeed(
      first,
      'albergue-norte',
      { keyId: next.keyId, publicKey: other.publicKey },
      at,
    );
    expect(await followSuccession(trusted(first), 'albergue-norte', [link], next.keyId)).toEqual({
      ok: false,
      reason: 'broken_chain',
    });
  });

  it('stops at a revoked key, pinned or reached through the chain', async () => {
    const { keys, links } = await chainOf(2);
    const [first, middle, last] = keys;
    if (first === undefined || middle === undefined || last === undefined) throw new Error('keys');
    expect(
      await followSuccession(trusted(first), 'albergue-norte', links, last.keyId, new Set([middle.keyId])),
    ).toEqual({ ok: false, reason: 'revoked' });
    expect(
      await followSuccession(trusted(first), 'albergue-norte', links, first.keyId, new Set([first.keyId])),
    ).toEqual({ ok: false, reason: 'revoked' });
  });

  it('an identity may publish its succession', async () => {
    const { keys, links } = await chainOf(1);
    const last = keys[1];
    if (last === undefined) throw new Error('keys');
    const identity = {
      protocol: 'lazo/1',
      id: 'albergue-norte',
      name: 'Albergue',
      kind: 'shelter',
      locality: 'CDMX',
      operator: 'Demo',
      keyId: last.keyId,
      publicKey: last.publicKey,
      succession: links,
    };
    expect(ShelterIdentitySchema.safeParse(identity).success).toBe(true);
  });
});
