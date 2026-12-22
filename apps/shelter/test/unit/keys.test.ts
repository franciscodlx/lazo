import { mkdtempSync, statSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { ShelterIdentitySchema, followSuccession } from '@lazo/protocol';
import { shelterIdentity } from '../../src/application/shelter-info.ts';
import { loadOrCreateKeys, loadSuccession, rotateKeys } from '../../src/infrastructure/keys.ts';

const profile = {
  id: 'albergue-norte',
  name: 'Albergue Norte',
  kind: 'shelter' as const,
  locality: 'CDMX',
  operator: 'Demo',
};

describe('key rotation (ADR 0014)', () => {
  it('replaces the key, keeps it private, and publishes a chain from the first key', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'lazo-keys-'));
    const first = await loadOrCreateKeys(join(dir, 'key.json'));
    expect(loadSuccession(dir)).toEqual([]);
    const one = await rotateKeys(dir, profile.id, new Date('2026-12-22T10:00:00Z'));
    const two = await rotateKeys(dir, profile.id, new Date('2026-12-23T10:00:00Z'));
    expect(one.fromKeyId).toBe(first.keyId);
    expect(two.fromKeyId).toBe(one.toKeyId);
    const current = await loadOrCreateKeys(join(dir, 'key.json'));
    expect(current.keyId).toBe(two.toKeyId);
    expect(statSync(join(dir, 'key.json')).mode & 0o777).toBe(0o600);

    const chain = loadSuccession(dir);
    expect(chain).toHaveLength(2);
    expect(await followSuccession(first, profile.id, chain, current.keyId)).toMatchObject({
      ok: true,
      hops: 2,
    });
    const identity = shelterIdentity(profile, current.keyId, current.publicKey, chain);
    expect(ShelterIdentitySchema.parse(identity).succession).toHaveLength(2);
  });

  it('publishes no succession field before the first rotation', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'lazo-keys-'));
    const keys = await loadOrCreateKeys(join(dir, 'key.json'));
    expect(shelterIdentity(profile, keys.keyId, keys.publicKey)).not.toHaveProperty('succession');
  });

  it('refuses to rotate a key that does not exist yet', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'lazo-keys-'));
    await expect(rotateKeys(dir, profile.id, new Date())).rejects.toThrow(/No key to rotate/);
  });
});
