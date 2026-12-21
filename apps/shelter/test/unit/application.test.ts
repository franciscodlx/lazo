import { aboutAge, exactAge } from '@lazo/match';
import { verify, type CheckAnswer } from '@lazo/protocol';
import { describe, expect, it } from 'vitest';
import { REF_TTL_MS } from '../../src/infrastructure/memory.ts';
import { SEEKER, SHELTER, shelterWorld } from '../support/world.ts';

const LUPE = { givenNames: 'Lupe', firstSurname: 'Hernández', age: aboutAge(68), sex: 'female' as const };
const SEARCH = {
  givenNames: 'María Guadalupe',
  firstSurname: 'Hernández',
  secondSurname: 'López',
  age: { years: 67 },
};

function expectOk<T>(result: { ok: true; value: T } | { ok: false; error: string }): T {
  if (!result.ok) throw new Error(`expected ok, got ${result.error}`);
  return result.value;
}

describe('CheckPerson', () => {
  it('answers a findable match with an opaque reference, signed by the shelter', async () => {
    const world = await shelterWorld();
    expectOk(world.register.execute({ person: LUPE, findability: 'open' }));

    const envelope = expectOk(await world.check.execute(SEARCH));
    const verified = await verify(world.keys.publicKey, envelope);

    expect(verified.ok).toBe(true);
    const answer: CheckAnswer = envelope.payload;
    expect(answer).toMatchObject({
      protocol: 'lazo/1',
      shelterId: SHELTER.id,
      checkedAt: '2027-01-05T10:00:00.000Z',
    });
    expect(answer.result).toEqual({
      status: 'possible_match',
      candidates: [
        { ref: 'ref-1', band: 'strong', reasons: ['given_nickname', 'surname_exact', 'age_consistent'] },
      ],
    });
    expect(JSON.stringify(answer)).not.toMatch(/Lupe|r1/);
  });

  it('gives the same answer as "nobody here" for someone who chose to be asked first', async () => {
    const world = await shelterWorld();
    expectOk(world.register.execute({ person: LUPE, findability: 'ask_first' }));
    const asked = expectOk(await world.check.execute(SEARCH));

    const empty = await shelterWorld();
    const nobody = expectOk(await empty.check.execute(SEARCH));

    expect(asked.payload.result).toEqual({ status: 'no_confirmed_match' });
    expect(asked.payload.result).toEqual(nobody.payload.result);
  });

  it('never discloses a child', async () => {
    const world = await shelterWorld();
    expectOk(
      world.register.execute({
        person: { givenNames: 'Sofía', firstSurname: 'Ramírez', age: exactAge(7) },
        findability: 'open',
      }),
    );
    const answer = expectOk(
      await world.check.execute({ givenNames: 'Sofía', firstSurname: 'Ramírez', age: { years: 7 } }),
    );
    expect(answer.payload.result).toEqual({ status: 'no_confirmed_match' });
  });

  it('refuses a search that does not name one person', async () => {
    const world = await shelterWorld();
    const answer = expectOk(await world.check.execute({ givenNames: 'M.', firstSurname: 'H.' }));
    expect(answer.payload.result).toEqual({ status: 'refused', missing: ['given_name', 'surname'] });
  });

  it('rejects malformed queries', async () => {
    const world = await shelterWorld();
    expect(await world.check.execute({ givenNames: 'Ana', phone: '555' })).toEqual({
      ok: false,
      error: 'invalid_query',
    });
  });

  it('returns at most two people', async () => {
    const world = await shelterWorld();
    for (let i = 0; i < 5; i++) {
      expectOk(
        world.register.execute({
          person: { givenNames: 'Juan', firstSurname: 'López', age: exactAge(40) },
          findability: 'open',
        }),
      );
    }
    const answer = expectOk(
      await world.check.execute({ givenNames: 'Juan', firstSurname: 'López', age: { years: 40 } }),
    );
    expect(
      answer.payload.result.status === 'possible_match' && answer.payload.result.candidates,
    ).toHaveLength(2);
  });
});

describe('a family leaves a request and the person decides', () => {
  it('runs end to end: search, request, staff ask, the person answers, the family reads the reply', async () => {
    const world = await shelterWorld();
    expectOk(world.register.execute({ person: LUPE, findability: 'open' }));
    const check = expectOk(await world.check.execute(SEARCH));
    const ref =
      check.payload.result.status === 'possible_match' ? check.payload.result.candidates[0]?.ref : undefined;

    const left = expectOk(await world.leave.execute({ query: SEARCH, ref, seeker: SEEKER }));
    expect(left.status.payload).toMatchObject({ code: left.code, state: 'waiting' });
    expect((await verify(world.keys.publicKey, left.status)).ok).toBe(true);

    const [item] = world.queue.execute();
    expect(item?.request.suggestedResidentId).toBe('r1');
    expect(item?.suggestions[0]?.residentId).toBe('r1');

    expectOk(world.ask.execute(item!.request.id, 'r1'));
    expect(expectOk(await world.status.execute(left.code)).payload.state).toBe('waiting');

    expectOk(
      world.answer.execute(item!.request.id, { kind: 'connect', reply: 'Estoy bien, llámame al 555 0202' }),
    );
    const status = expectOk(await world.status.execute(left.code.toLowerCase()));
    expect(status.payload).toMatchObject({ state: 'reply', reply: 'Estoy bien, llámame al 555 0202' });
    expect(world.queue.execute()).toEqual([]);
  });

  it('keeps a request waiting until the person arrives, then tells staff', async () => {
    const world = await shelterWorld();
    const left = expectOk(await world.leave.execute({ query: SEARCH, seeker: SEEKER }));

    const arrival = expectOk(world.register.execute({ person: LUPE, findability: 'ask_first' }));

    expect(arrival.lookingForThem).toHaveLength(1);
    expect(arrival.lookingForThem[0]).toMatchObject({ residentId: 'r1', band: 'strong' });
    expect(world.requests.byCode(left.code)?.id).toBe(arrival.lookingForThem[0]?.requestId);
  });

  it('tells the family only "safe" when that is all the person wants to share', async () => {
    const world = await shelterWorld();
    expectOk(world.register.execute({ person: LUPE, findability: 'ask_first' }));
    const left = expectOk(await world.leave.execute({ query: SEARCH, seeker: SEEKER }));
    const id = world.requests.byCode(left.code)!.id;
    expectOk(world.ask.execute(id, 'r1'));
    expectOk(world.answer.execute(id, { kind: 'safe_only' }));

    const status = expectOk(await world.status.execute(left.code));
    expect(status.payload.state).toBe('safe');
    expect(status.payload.reply).toBeUndefined();
  });

  it('ignores an expired reference instead of trusting it', async () => {
    const world = await shelterWorld();
    expectOk(world.register.execute({ person: LUPE, findability: 'open' }));
    const check = expectOk(await world.check.execute(SEARCH));
    const ref =
      check.payload.result.status === 'possible_match' ? check.payload.result.candidates[0]?.ref : undefined;
    world.clock.advance(REF_TTL_MS + 1);

    const left = expectOk(await world.leave.execute({ query: SEARCH, ref, seeker: SEEKER }));
    expect(world.requests.byCode(left.code)?.suggestedResidentId).toBeUndefined();
  });

  it('refuses vague or malformed requests, and bad seekers', async () => {
    const world = await shelterWorld();
    expect(await world.leave.execute({ query: { givenNames: 'M.' }, seeker: SEEKER })).toEqual({
      ok: false,
      error: 'query_too_vague',
    });
    expect(await world.leave.execute({ query: 'x', seeker: SEEKER })).toEqual({
      ok: false,
      error: 'invalid_query',
    });
    expect(await world.leave.execute({ query: SEARCH, seeker: { ...SEEKER, contact: '' } })).toEqual({
      ok: false,
      error: 'contact_required',
    });
  });

  it('never hands out the same code twice', async () => {
    const same = new Uint8Array([1, 2, 3, 4, 5, 6, 7, 8]);
    const world = await shelterWorld({ codeBytes: [same, same, new Uint8Array([9, 9, 9, 9, 9, 9, 9, 9])] });
    const first = expectOk(await world.leave.execute({ query: SEARCH, seeker: SEEKER }));
    const second = expectOk(await world.leave.execute({ query: SEARCH, seeker: SEEKER }));
    expect(second.code).not.toBe(first.code);
  });

  it('answers status lookups for unknown or malformed codes', async () => {
    const world = await shelterWorld();
    expect(await world.status.execute('nope')).toEqual({ ok: false, error: 'invalid_code' });
    expect(await world.status.execute('LZ-0000-0000')).toEqual({ ok: false, error: 'not_found' });
  });
});

describe('staff work', () => {
  it('skips residents who said "not me" and lets staff close requests', async () => {
    const world = await shelterWorld();
    expectOk(world.register.execute({ person: LUPE, findability: 'open' }));
    const left = expectOk(await world.leave.execute({ query: SEARCH, seeker: SEEKER }));
    const id = world.requests.byCode(left.code)!.id;

    expectOk(world.ask.execute(id, 'r1'));
    expectOk(world.answer.execute(id, { kind: 'not_them' }));
    expect(world.queue.execute()[0]?.suggestions).toEqual([]);

    expect(expectOk(world.close.execute(id)).state).toBe('closed');
    expect(expectOk(await world.status.execute(left.code)).payload.state).toBe('closed');
  });

  it('refuses to ask about hidden residents or unknown records', async () => {
    const world = await shelterWorld();
    expectOk(world.register.execute({ person: LUPE, findability: 'hidden' }));
    const left = expectOk(await world.leave.execute({ query: SEARCH, seeker: SEEKER }));
    const id = world.requests.byCode(left.code)!.id;

    expect(world.ask.execute(id, 'r1')).toEqual({ ok: false, error: 'resident_hidden' });
    expect(world.ask.execute(id, 'r404')).toEqual({ ok: false, error: 'resident_not_found' });
    expect(world.ask.execute('q404', 'r1')).toEqual({ ok: false, error: 'request_not_found' });
    expect(world.answer.execute('q404', { kind: 'decline' })).toEqual({
      ok: false,
      error: 'request_not_found',
    });
    expect(world.close.execute('q404')).toEqual({ ok: false, error: 'request_not_found' });
  });

  it('records corrections and departures', async () => {
    const world = await shelterWorld();
    const lupe = expectOk(world.register.execute({ person: LUPE, findability: 'ask_first' })).resident;

    const corrected = expectOk(world.correct.execute(lupe.id, { person: LUPE, findability: 'open' }));
    expect(corrected.resident.findability).toBe('open');
    expect(world.correct.execute('r404', { person: LUPE, findability: 'open' })).toEqual({
      ok: false,
      error: 'not_found',
    });
    expect(world.correct.execute(lupe.id, { person: { givenNames: '' }, findability: 'open' })).toEqual({
      ok: false,
      error: 'given_name_required',
    });
    expect(world.register.execute({ person: { givenNames: '' }, findability: 'open' }).ok).toBe(false);

    expect(expectOk(world.presence.execute(lupe.id, 'transferred')).presence).toBe('transferred');
    expect(world.presence.execute('r404', 'left')).toEqual({ ok: false, error: 'not_found' });

    const after = expectOk(await world.check.execute(SEARCH));
    expect(after.payload.result).toEqual({ status: 'no_confirmed_match' });
  });

  it("puts the family's own pick first among the suggestions", async () => {
    const world = await shelterWorld();
    expectOk(world.register.execute({ person: { ...LUPE, givenNames: 'Guadalupe' }, findability: 'open' }));
    expectOk(world.register.execute({ person: LUPE, findability: 'open' }));
    const check = expectOk(await world.check.execute(SEARCH));
    const candidates =
      check.payload.result.status === 'possible_match' ? check.payload.result.candidates : [];
    const second = candidates[1]?.ref;

    expectOk(await world.leave.execute({ query: SEARCH, ref: second, seeker: SEEKER }));
    const [item] = world.queue.execute();
    expect(item?.suggestions[0]?.residentId).toBe(item?.request.suggestedResidentId);
  });
});
