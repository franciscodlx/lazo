import { describe, expect, it } from 'vitest';
import {
  canonicalJson,
  fromBase64Url,
  generateKeyPair,
  importKeyPair,
  keyFingerprint,
  sign,
  toBase64Url,
  verify,
} from '../src/index.ts';

describe('canonicalJson', () => {
  it('sorts keys at every level and drops undefined fields', () => {
    expect(canonicalJson({ b: 1, a: { d: [3, { y: 1, x: 2 }], c: undefined } })).toBe(
      '{"a":{"d":[3,{"x":2,"y":1}]},"b":1}',
    );
  });

  it('writes undefined inside arrays as null, like JSON.stringify', () => {
    expect(canonicalJson([1, undefined, 'x'])).toBe('[1,null,"x"]');
  });

  it('refuses values JSON cannot hold', () => {
    expect(() => canonicalJson(() => 1)).toThrow(TypeError);
  });
});

describe('base64url', () => {
  it('round-trips bytes', () => {
    const bytes = new Uint8Array([0, 251, 255, 62, 63, 1]);
    expect(fromBase64Url(toBase64Url(bytes))).toEqual(bytes);
    expect(toBase64Url(bytes)).not.toMatch(/[+/=]/);
  });
});

describe('sign and verify', () => {
  it('accepts an answer signed by the pinned shelter key', async () => {
    const keys = await generateKeyPair();
    const envelope = await sign(keys, { status: 'no_confirmed_match', n: 1 });

    await expect(verify(keys.publicKey, envelope)).resolves.toEqual({
      ok: true,
      payload: { status: 'no_confirmed_match', n: 1 },
    });
  });

  it('rejects a payload changed after signing', async () => {
    const keys = await generateKeyPair();
    const envelope = await sign(keys, { status: 'no_confirmed_match' });
    const forged = { ...envelope, payload: { status: 'possible_match' } };

    await expect(verify(keys.publicKey, forged)).resolves.toEqual({ ok: false, reason: 'bad_signature' });
  });

  it('rejects an answer signed by someone else, even if it names itself correctly', async () => {
    const shelter = await generateKeyPair();
    const impostor = await generateKeyPair();
    const envelope = await sign(impostor, { status: 'possible_match' });

    await expect(verify(shelter.publicKey, envelope)).resolves.toEqual({ ok: false, reason: 'wrong_key' });
    await expect(verify(shelter.publicKey, { ...envelope, keyId: shelter.keyId })).resolves.toEqual({
      ok: false,
      reason: 'bad_signature',
    });
  });

  it('rejects a malformed signature without throwing', async () => {
    const keys = await generateKeyPair();
    const envelope = await sign(keys, { a: 1 });
    await expect(verify(keys.publicKey, { ...envelope, signature: '***' })).resolves.toEqual({
      ok: false,
      reason: 'bad_signature',
    });
  });

  it('restores a stored private key with the same key id', async () => {
    const original = await generateKeyPair();
    const restored = await importKeyPair(original.privateJwk);
    expect(restored.keyId).toBe(original.keyId);
    expect(restored.keyId).toBe(await keyFingerprint(original.publicKey));

    const envelope = await sign(restored, { ok: true });
    expect((await verify(original.publicKey, envelope)).ok).toBe(true);
  });

  it('refuses a private key that is not Ed25519', async () => {
    await expect(importKeyPair({ kty: 'EC', crv: 'P-256' })).rejects.toThrow(/Ed25519/);
  });
});
