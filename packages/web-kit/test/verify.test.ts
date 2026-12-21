import { describe, expect, it } from 'vitest';
import { digestQuery, generateKeyPair, sign } from '@lazo/protocol';
import { checkAnswer, type PinnedPlace } from '../src/index.ts';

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
