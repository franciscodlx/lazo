import { describe, expect, it } from 'vitest';
import { digestQuery, generateKeyPair, sign, type KeyPair } from '@lazo/protocol';
import type { PinnedPlace } from '@lazo/web-kit';
import { checkStatus, summarize, sweep } from '../site/src/lib/sweep.ts';

const QUERY = { givenNames: 'Ximena', firstSurname: 'Báez', age: { years: 34 } };

async function placeWith(id: string): Promise<{ place: PinnedPlace; keys: KeyPair }> {
  const keys = await generateKeyPair();
  return {
    keys,
    place: {
      id,
      name: id,
      kind: 'shelter',
      locality: 'CDMX',
      origin: `https://${id}.example`,
      network: id.replace(/-/g, '_'),
      keyId: keys.keyId,
      publicKey: keys.publicKey,
    },
  };
}

type Handler = (url: string, init?: RequestInit) => Promise<Response> | Response;
const fakeFetch = (handler: Handler) =>
  ((url: string, init?: RequestInit) => Promise.resolve(handler(url, init))) as unknown as typeof fetch;
const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });

describe('sweep', () => {
  it('asks every place, trusts only answers signed by that place for this question', async () => {
    const norte = await placeWith('norte');
    const sur = await placeWith('sur');
    const impostor = await placeWith('impostor');
    const digest = await digestQuery(QUERY);
    const bodies = new Map<string, unknown>([
      [
        norte.place.origin,
        await sign(norte.keys, {
          protocol: 'lazo/1',
          shelterId: 'norte',
          checkedAt: 'x',
          queryDigest: digest,
          result: {
            status: 'possible_match',
            candidates: [{ ref: 'r1', band: 'strong', reasons: ['given_exact', 'surname_exact'] }],
          },
        }),
      ],
      [
        sur.place.origin,
        await sign(impostor.keys, {
          protocol: 'lazo/1',
          shelterId: 'sur',
          checkedAt: 'x',
          queryDigest: digest,
          result: { status: 'no_confirmed_match' },
        }),
      ],
    ]);
    const sent: string[] = [];
    const results = await sweep(QUERY, [norte.place, sur.place], {
      fetch: fakeFetch((url, init) => {
        sent.push(`${url} ${init?.body as string}`);
        return json(bodies.get(new URL(url).origin));
      }),
    });

    expect(sent).toEqual([
      `https://norte.example/api/check ${JSON.stringify(QUERY)}`,
      `https://sur.example/api/check ${JSON.stringify(QUERY)}`,
    ]);
    expect(results[0]?.outcome).toEqual({
      kind: 'answered',
      result: {
        status: 'possible_match',
        candidates: [{ ref: 'r1', band: 'strong', reasons: ['given_exact', 'surname_exact'] }],
      },
      candidates: [
        { ref: 'r1', band: 'strong', why: 'the given name is the same and the surname is the same' },
      ],
    });
    expect(results[1]?.outcome).toEqual({ kind: 'untrusted', check: 'wrong_key' });
    expect(summarize(results)).toMatchObject({
      asked: 2,
      possible: 1,
      strong: 1,
      untrusted: 1,
      unreachable: 0,
      refused: false,
    });
  });

  it('reports places that are down, busy, or answer garbage', async () => {
    const [down, busy, broken, refusing] = await Promise.all(
      ['down', 'busy', 'broken', 'refusing'].map(placeWith),
    );
    const results = await sweep(QUERY, [down!.place, busy!.place, broken!.place, refusing!.place], {
      fetch: fakeFetch((url) => {
        if (url.includes('down')) throw new Error('offline');
        if (url.includes('busy')) return new Response('slow down', { status: 429 });
        if (url.includes('broken')) return new Response('<html>', { status: 200 });
        return new Response('', { status: 500 });
      }),
    });
    expect(results.map((r) => r.outcome.kind)).toEqual([
      'unreachable',
      'limited',
      'untrusted',
      'unreachable',
    ]);
    expect(summarize(results).unreachable).toBe(3);
  });

  it('summarizes refusals and plain no-matches', async () => {
    const a = await placeWith('a');
    const results = await sweep({ givenNames: 'M.' }, [a.place], {
      fetch: fakeFetch(async () =>
        json(
          await sign(a.keys, {
            protocol: 'lazo/1',
            shelterId: 'a',
            checkedAt: 'x',
            queryDigest: await digestQuery({ givenNames: 'M.' }),
            result: { status: 'refused', missing: ['surname'] },
          }),
        ),
      ),
    });
    expect(summarize(results)).toMatchObject({ refused: true, possible: 0, noMatch: 0 });
  });
});

describe('checkStatus', () => {
  it('reads a signed status for its own code only', async () => {
    const a = await placeWith('a');
    const status = await sign(a.keys, {
      protocol: 'lazo/1',
      shelterId: 'a',
      code: 'LZ-0000-0001',
      state: 'reply',
      updatedAt: 't',
      reply: 'Llámame',
    });
    expect(await checkStatus(a.place, 'LZ-0000-0001', { fetch: fakeFetch(() => json(status)) })).toEqual({
      kind: 'status',
      state: 'reply',
      reply: 'Llámame',
      updatedAt: 't',
    });
    expect(await checkStatus(a.place, 'LZ-9999-9999', { fetch: fakeFetch(() => json(status)) })).toEqual({
      kind: 'untrusted',
    });
  });

  it('distinguishes unknown codes, outages and bad answers', async () => {
    const a = await placeWith('a');
    expect(
      await checkStatus(a.place, 'c', { fetch: fakeFetch(() => new Response('', { status: 404 })) }),
    ).toEqual({ kind: 'unknown_code' });
    expect(
      await checkStatus(a.place, 'c', { fetch: fakeFetch(() => new Response('', { status: 503 })) }),
    ).toEqual({ kind: 'unreachable' });
    expect(
      await checkStatus(a.place, 'c', {
        fetch: fakeFetch(() => {
          throw new Error('x');
        }),
      }),
    ).toEqual({ kind: 'unreachable' });
    expect(await checkStatus(a.place, 'c', { fetch: fakeFetch(() => new Response('nope')) })).toEqual({
      kind: 'untrusted',
    });
  });
});
