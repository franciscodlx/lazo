import { describe, expect, it } from 'vitest';
import { generateKeyPair } from '@lazo/protocol';
import { pinDirectory, revokeKey } from '../src/directory.ts';
import { partnerTool, placeById, placeByOrigin, loadDirectory } from '../site/src/lib/directory.ts';
import { SavedRequests } from '../site/src/lib/requests.ts';

function memoryStorage() {
  const data = new Map<string, string>();
  return {
    getItem: (k: string) => data.get(k) ?? null,
    setItem: (k: string, v: string) => void data.set(k, v),
    data,
  };
}

describe('SavedRequests', () => {
  it('adds once, lists newest first, removes, and survives junk', () => {
    const storage = memoryStorage();
    const store = new SavedRequests(storage);
    const a = { shelterId: 'norte', code: 'LZ-0000-0001', sought: 'Ana', savedAt: '1' };
    const b = { shelterId: 'sur', code: 'LZ-0000-0002', sought: 'Ana', savedAt: '2' };
    expect(store.add(a)).toBe(true);
    expect(store.add(a)).toBe(false);
    store.add(b);
    expect(store.list().map((r) => r.code)).toEqual(['LZ-0000-0002', 'LZ-0000-0001']);
    store.remove('sur', 'LZ-0000-0002');
    expect(store.list()).toEqual([a]);
    storage.data.set('lazo:requests', '{not json');
    expect(store.list()).toEqual([]);
    storage.data.set('lazo:requests', JSON.stringify([{ code: 1 }, a]));
    expect(store.list()).toEqual([a]);
    storage.data.set('lazo:requests', '{}');
    expect(store.list()).toEqual([]);
  });
});

describe('directory pinning', () => {
  it('pins each published identity and reports what it could not pin', async () => {
    const keys = await generateKeyPair();
    const identity = {
      protocol: 'lazo/1',
      id: 'albergue-norte',
      name: 'Albergue Norte',
      kind: 'shelter',
      locality: 'CDMX',
      operator: 'Demo',
      keyId: keys.keyId,
      publicKey: keys.publicKey,
    };
    const source = {
      name: 'Test',
      places: [
        { origin: 'https://norte.example/', network: 'albergue_norte', name: 'Norte' },
        { origin: 'https://down.example', network: 'down_place', name: 'Down' },
        { origin: 'https://copy.example', network: 'copy_place', name: 'Copy' },
      ],
    };
    const { directory, problems } = pinDirectory(
      source,
      new Map<string, unknown>([
        ['https://norte.example', identity],
        ['https://copy.example', identity],
      ]),
      new Date('2027-01-05T00:00:00Z'),
    );
    expect(directory.places.map((p) => [p.id, p.origin, p.keyId])).toEqual([
      ['albergue-norte', 'https://norte.example', keys.keyId],
      ['albergue-norte', 'https://copy.example', keys.keyId],
    ]);
    expect(problems).toEqual([
      { origin: 'https://down.example', problem: 'no valid /.well-known/lazo-shelter.json' },
      { origin: 'albergue-norte', problem: 'duplicate place id' },
    ]);

    const fetcher = (() =>
      Promise.resolve(new Response(JSON.stringify(directory)))) as unknown as typeof fetch;
    const loaded = await loadDirectory(fetcher);
    expect(placeByOrigin(loaded, 'https://norte.example')?.id).toBe('albergue-norte');
    expect(placeById(loaded, 'nope')).toBeUndefined();
    const [first] = loaded.places;
    expect(first && partnerTool(first)).toBe('albergue_norte');
    await expect(loadDirectory(() => Promise.resolve(new Response('', { status: 404 })))).rejects.toThrow(
      /404/,
    );
  });
});

describe('revoking a key (ADR 0014)', () => {
  const pinned = {
    protocol: 'lazo/1',
    name: 'T',
    pinnedAt: '2026-12-21T00:00:00.000Z',
    places: [
      {
        id: 'albergue-norte',
        name: 'Albergue Norte',
        kind: 'shelter',
        locality: 'CDMX',
        origin: 'https://norte.example',
        network: 'albergue_norte',
        keyId: 'pinned-key-1',
        publicKey: { kty: 'OKP', crv: 'Ed25519', x: 'x'.repeat(43) },
      },
    ],
  };
  const now = new Date('2026-12-22T10:00:00Z');

  it('adds the pinned key, with its place and reason, to a directory that had no revoked list', () => {
    const result = revokeKey(pinned, 'pinned-key-1', 'Laptop stolen', now);
    expect(result).toMatchObject({ ok: true, placeName: 'Albergue Norte' });
    expect(result.ok && result.directory.revoked).toEqual([
      { keyId: 'pinned-key-1', placeId: 'albergue-norte', reason: 'Laptop stolen', at: now.toISOString() },
    ]);
  });

  it('can revoke a later key the place published, but not an unknown one', () => {
    expect(revokeKey(pinned, 'later-key-2', 'Leaked', now, () => ['later-key-2']).ok).toBe(true);
    expect(revokeKey(pinned, 'typo', 'Leaked', now)).toEqual({
      ok: false,
      problem: 'no place uses or used key typo',
    });
  });

  it('refuses twice, without a reason, or on something that is not a directory', () => {
    const once = revokeKey(pinned, 'pinned-key-1', 'Lost', now);
    if (!once.ok) throw new Error('first revoke failed');
    expect(revokeKey(once.directory, 'pinned-key-1', 'Lost', now)).toEqual({
      ok: false,
      problem: 'already revoked',
    });
    expect(revokeKey(pinned, 'pinned-key-1', '  ', now).ok).toBe(false);
    expect(revokeKey({ hello: 1 }, 'pinned-key-1', 'x', now)).toEqual({
      ok: false,
      problem: 'not a pinned directory',
    });
  });
});
