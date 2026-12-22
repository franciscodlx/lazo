import { describe, expect, it } from 'vitest';
import { digestQuery, generateKeyPair, sign, succeed } from '@lazo/protocol';
import { checkAnswer, publishedSuccession, type PinnedPlace } from '../src/index.ts';

const QUESTION = { givenNames: 'Ana', firstSurname: 'Vega' };

async function place(): Promise<{ place: PinnedPlace; keys: Awaited<ReturnType<typeof generateKeyPair>> }> {
  const keys = await generateKeyPair();
  return {
    keys,
    place: {
      id: 'albergue-norte',
      name: 'Albergue Norte',
      kind: 'shelter',
      locality: 'CDMX',
      origin: 'https://norte.example',
      network: 'albergue_norte',
      keyId: keys.keyId,
      publicKey: keys.publicKey,
    },
  };
}

describe('checkAnswer', () => {
  it('trusts an answer signed by the pinned place for the question asked', async () => {
    const { place: p, keys } = await place();
    const envelope = await sign(keys, { shelterId: p.id, queryDigest: await digestQuery(QUESTION) });
    expect(await checkAnswer(p, envelope, QUESTION)).toBe('ok');
    expect(await checkAnswer(p, envelope)).toBe('ok');
  });

  it('rejects impostors, replays from another place and answers to another question', async () => {
    const { place: p, keys } = await place();
    const impostor = await generateKeyPair();
    const digest = await digestQuery(QUESTION);

    expect(
      await checkAnswer(p, await sign(impostor, { shelterId: p.id, queryDigest: digest }), QUESTION),
    ).toBe('wrong_key');
    const forged = await sign(keys, { shelterId: p.id, queryDigest: digest });
    expect(await checkAnswer(p, { ...forged, payload: { ...forged.payload, shelterId: 'x' } })).toBe(
      'bad_signature',
    );
    expect(
      await checkAnswer(p, await sign(keys, { shelterId: 'hospital-sur', queryDigest: digest }), QUESTION),
    ).toBe('wrong_place');
    expect(await checkAnswer(p, await sign(keys, { shelterId: p.id, queryDigest: 'other' }), QUESTION)).toBe(
      'wrong_question',
    );
  });
});

describe('rotated and revoked keys (ADR 0014)', () => {
  const at = new Date('2026-12-22T10:00:00Z');

  it('trusts an answer from a key the pinned key handed over to, and only with the succession', async () => {
    const { place: p, keys } = await place();
    const next = await generateKeyPair();
    const chain = [await succeed(keys, p.id, next, at)];
    const answer = await sign(next, { shelterId: p.id });
    expect(await checkAnswer(p, answer)).toBe('wrong_key');
    expect(await checkAnswer(p, answer, undefined, { succession: () => Promise.resolve(chain) })).toBe('ok');
  });

  it('refuses a rotation the place cannot prove, or one that fails to load', async () => {
    const { place: p } = await place();
    const attacker = await generateKeyPair();
    const chain = [await succeed(attacker, p.id, attacker, at)];
    const answer = await sign(attacker, { shelterId: p.id });
    expect(await checkAnswer(p, answer, undefined, { succession: () => Promise.resolve(chain) })).toBe(
      'wrong_key',
    );
    expect(
      await checkAnswer(p, answer, undefined, { succession: () => Promise.reject(new Error('offline')) }),
    ).toBe('wrong_key');
  });

  it('refuses anything signed by a revoked key, pinned or rotated', async () => {
    const { place: p, keys } = await place();
    const next = await generateKeyPair();
    const chain = [await succeed(keys, p.id, next, at)];
    const succession = () => Promise.resolve(chain);
    expect(
      await checkAnswer(p, await sign(keys, { shelterId: p.id }), undefined, {
        revoked: new Set([keys.keyId]),
      }),
    ).toBe('revoked');
    expect(
      await checkAnswer(p, await sign(next, { shelterId: p.id }), undefined, {
        revoked: new Set([keys.keyId]),
        succession,
      }),
    ).toBe('revoked');
  });
});

describe('publishedSuccession', () => {
  it('reads the place identity once and keeps only its own rotations', async () => {
    const { place: p, keys } = await place();
    const next = await generateKeyPair();
    const link = await succeed(keys, p.id, next, new Date('2026-12-22T10:00:00Z'));
    const identity = {
      protocol: 'lazo/1',
      id: p.id,
      name: p.name,
      kind: p.kind,
      locality: p.locality,
      operator: 'Demo',
      keyId: next.keyId,
      publicKey: next.publicKey,
      succession: [link],
    };
    let calls = 0;
    const fetcher = (() => {
      calls++;
      return Promise.resolve(new Response(JSON.stringify(identity)));
    }) as unknown as typeof fetch;
    const read = publishedSuccession(fetcher);
    expect(await read(p)).toEqual([link]);
    await read(p);
    expect(calls).toBe(1);
    const other = publishedSuccession(() =>
      Promise.resolve(new Response(JSON.stringify({ ...identity, id: 'hospital-sur' }))),
    );
    expect(await other(p)).toEqual([]);
    const broken = publishedSuccession(() => Promise.reject(new Error('down')));
    expect(await broken(p)).toEqual([]);
    const missing = publishedSuccession(() => Promise.resolve(new Response('no', { status: 404 })));
    expect(await missing(p)).toEqual([]);
  });
});
