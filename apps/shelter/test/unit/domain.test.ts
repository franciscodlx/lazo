import { aboutAge, exactAge } from '@lazo/match';
import { describe, expect, it } from 'vitest';
import { disclosureFor } from '../../src/domain/disclosure.ts';
import {
  correctResident,
  recordPresence,
  registerResident,
  type Resident,
} from '../../src/domain/resident.ts';
import {
  askResident,
  closeRequest,
  openRequest,
  publicState,
  recordAnswer,
  type TracingRequest,
} from '../../src/domain/tracing-request.ts';
import { requestsFor, suggestResidents } from '../../src/domain/suggestions.ts';

const NOW = new Date('2027-01-05T10:00:00Z');
const LATER = new Date('2027-01-05T12:00:00Z');

function resident(overrides: Partial<Resident> = {}): Resident {
  const made = registerResident(
    'r1',
    { givenNames: 'Lupe', firstSurname: 'Hernández', age: aboutAge(68), sex: 'female' },
    'open',
    NOW,
  );
  if (!made.ok) throw new Error(made.error);
  return { ...made.value, ...overrides };
}

function request(overrides: Partial<TracingRequest> = {}): TracingRequest {
  const made = openRequest({
    id: 'q1',
    code: 'LZ-0000-0001',
    sought: { givenNames: 'María Guadalupe', firstSurname: 'Hernández', age: exactAge(67) },
    seeker: { contact: ' 555 0101 ', relationship: 'son', message: 'Hola mamá' },
    now: NOW,
  });
  if (!made.ok) throw new Error(made.error);
  return { ...made.value, ...overrides };
}

describe('registerResident', () => {
  it('needs only a given name, and trims what it keeps', () => {
    const made = registerResident(
      'r9',
      { givenNames: '  Unknown woman ', firstSurname: '  ' },
      'ask_first',
      NOW,
    );
    expect(made.ok && made.value.person).toEqual({
      givenNames: 'Unknown woman',
      firstSurname: undefined,
      secondSurname: undefined,
      age: undefined,
      sex: undefined,
      hometown: undefined,
    });
    expect(registerResident('r9', { givenNames: ' ' }, 'open', NOW)).toEqual({
      ok: false,
      error: 'given_name_required',
    });
    expect(registerResident('r9', { givenNames: 'A'.repeat(61) }, 'open', NOW)).toEqual({
      ok: false,
      error: 'name_too_long',
    });
  });

  it('never lets a child be found by search, whatever was chosen', () => {
    const child = registerResident('r2', { givenNames: 'Sofía', age: exactAge(7) }, 'open', NOW);
    expect(child.ok && child.value.findability).toBe('ask_first');
    const teen = registerResident('r3', { givenNames: 'Iván', age: aboutAge(17) }, 'open', NOW);
    expect(teen.ok && teen.value.findability).toBe('ask_first');
  });

  it('keeps the same rules when staff correct a record', () => {
    const corrected = correctResident(resident(), { givenNames: 'Lupe', age: exactAge(12) }, 'open', LATER);
    expect(corrected.ok && corrected.value.findability).toBe('ask_first');
    expect(corrected.ok && corrected.value.updatedAt).toBe(LATER);
    expect(correctResident(resident(), { givenNames: '' }, 'open', LATER).ok).toBe(false);
  });
});

describe('disclosureFor', () => {
  it('discloses only adults present who chose to be findable', () => {
    expect(disclosureFor(resident())).toBe('disclose');
    expect(disclosureFor(resident({ findability: 'ask_first' }))).toBe('relay');
    expect(disclosureFor(resident({ findability: 'hidden' }))).toBe('never');
    expect(disclosureFor(recordPresence(resident(), 'transferred', LATER))).toBe('relay');
    expect(disclosureFor(resident({ person: { givenNames: 'Ana', age: exactAge(9) } }))).toBe('relay');
  });
});

describe('tracing request lifecycle', () => {
  it('opens waiting, with a trimmed seeker', () => {
    const opened = request();
    expect(opened.state).toBe('waiting');
    expect(opened.seeker.contact).toBe('555 0101');
  });

  it('validates the seeker', () => {
    const base = { id: 'q', code: 'c', sought: { givenNames: 'A' }, now: NOW };
    const seeker = { contact: 'x', relationship: '', message: '' };
    expect(openRequest({ ...base, seeker: { ...seeker, contact: ' ' } })).toEqual({
      ok: false,
      error: 'contact_required',
    });
    expect(openRequest({ ...base, seeker: { ...seeker, contact: 'x'.repeat(121) } })).toEqual({
      ok: false,
      error: 'contact_too_long',
    });
    expect(openRequest({ ...base, seeker: { ...seeker, relationship: 'x'.repeat(41) } })).toEqual({
      ok: false,
      error: 'relationship_too_long',
    });
    expect(openRequest({ ...base, seeker: { ...seeker, message: 'x'.repeat(281) } })).toEqual({
      ok: false,
      error: 'message_too_long',
    });
  });

  it('moves through ask and answer, and shows the family only coarse states', () => {
    const asked = askResident(request(), 'r1', LATER);
    expect(asked.ok && asked.value.state).toBe('asking');
    if (!asked.ok) return;
    expect(publicState(asked.value.state)).toBe('waiting');

    const connected = recordAnswer(asked.value, { kind: 'connect', reply: ' Call me at 555 0202 ' }, LATER);
    expect(connected.ok && connected.value.reply).toBe('Call me at 555 0202');
    expect(connected.ok && publicState(connected.value.state)).toBe('reply');

    const safe = recordAnswer(asked.value, { kind: 'safe_only' }, LATER);
    expect(safe.ok && publicState(safe.value.state)).toBe('safe');

    const declined = recordAnswer(asked.value, { kind: 'decline' }, LATER);
    expect(declined.ok && publicState(declined.value.state)).toBe('closed');
  });

  it('goes back to waiting when the resident is not the person, and remembers it', () => {
    const asked = askResident(request(), 'r1', LATER);
    if (!asked.ok) throw new Error(asked.error);
    const back = recordAnswer(asked.value, { kind: 'not_them' }, LATER);
    expect(back.ok && back.value).toMatchObject({
      state: 'waiting',
      residentId: undefined,
      ruledOut: ['r1'],
    });
  });

  it('refuses answers out of order and empty replies', () => {
    expect(askResident(request({ state: 'asking' }), 'r1', LATER)).toEqual({
      ok: false,
      error: 'not_waiting',
    });
    expect(recordAnswer(request(), { kind: 'decline' }, LATER)).toEqual({ ok: false, error: 'not_asking' });
    const asking = request({ state: 'asking', residentId: 'r1' });
    expect(recordAnswer(asking, { kind: 'connect', reply: ' ' }, LATER)).toEqual({
      ok: false,
      error: 'reply_required',
    });
    expect(recordAnswer(asking, { kind: 'connect', reply: 'x'.repeat(281) }, LATER)).toEqual({
      ok: false,
      error: 'reply_too_long',
    });
  });

  it('closes open requests and leaves answered ones alone', () => {
    expect(closeRequest(request(), LATER).state).toBe('closed');
    const connected = request({ state: 'connected', reply: 'hi' });
    expect(closeRequest(connected, LATER)).toBe(connected);
    expect(publicState('closed')).toBe('closed');
  });
});

describe('suggestions', () => {
  it('suggests residents for a waiting request, never hidden or ruled-out ones', () => {
    const lupe = resident();
    expect(suggestResidents(request(), [lupe]).map((s) => s.residentId)).toEqual(['r1']);
    expect(suggestResidents(request(), [resident({ findability: 'hidden' })])).toEqual([]);
    expect(suggestResidents(request({ ruledOut: ['r1'] }), [lupe])).toEqual([]);
    expect(suggestResidents(request({ state: 'asking' }), [lupe])).toEqual([]);
  });

  it('includes residents who chose to be asked first: staff ask them', () => {
    expect(suggestResidents(request(), [resident({ findability: 'ask_first' })])).toHaveLength(1);
  });

  it('finds the waiting requests a new arrival may answer', () => {
    const waiting = request();
    const other = request({ id: 'q2', sought: { givenNames: 'Pedro', firstSurname: 'Salas' } });
    expect(requestsFor(resident(), [waiting, other]).map((s) => s.requestId)).toEqual(['q1']);
    expect(requestsFor(resident({ findability: 'hidden' }), [waiting])).toEqual([]);
    expect(requestsFor(resident(), [request({ state: 'asking' })])).toEqual([]);
  });
});
