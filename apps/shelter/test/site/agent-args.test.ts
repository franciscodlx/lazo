import { describe, expect, it } from 'vitest';
import { describeSought } from '../../site/src/lib/contact-form.ts';
import { refusal, toQuery } from '../../site/src/lib/shelter-page.ts';
import { ApiError } from '../../site/src/lib/api.ts';

describe('the request form', () => {
  it('describes the person sought on the request form', () => {
    expect(
      describeSought({ givenNames: 'Ana', firstSurname: 'Vega', age: { years: 29 }, hometown: 'Tlalpan' }),
    ).toBe('Ana Vega, 29, from Tlalpan');
    expect(describeSought({ givenNames: 'Ana', age: { min: 60, max: 70 } })).toBe('Ana, 60–70');
  });
});

describe('what an agent may send', () => {
  it('turns flat agent arguments into a protocol query', () => {
    expect(
      toQuery({ givenNames: 'Lupe', firstSurname: 'Hernández', ageFrom: 70, ageTo: 65, secondSurname: ' ' }),
    ).toEqual({
      givenNames: 'Lupe',
      firstSurname: 'Hernández',
      age: { min: 65, max: 70 },
    });
    expect(toQuery({ givenNames: 'Lupe', ageYears: 67, sex: 'female', hometown: 'Tláhuac' })).toEqual({
      givenNames: 'Lupe',
      age: { years: 67 },
      sex: 'female',
      hometown: 'Tláhuac',
    });
  });

  it('refuses arguments the protocol does not accept', () => {
    expect(toQuery({ givenNames: '', ageYears: 400 })).toMatchObject({ ok: false });
  });

  it('turns server refusals into reasons the agent can repeat', () => {
    expect(refusal(new ApiError(400, 'query_too_vague')).reason).toMatch(/full given name/);
    expect(refusal(new ApiError(429, 'Too many requests')).reason).toBe('Too many requests');
    expect(refusal(new ApiError(400, 'weird')).reason).toMatch(/weird/);
    expect(refusal(new Error('offline')).reason).toMatch(/could not be reached/);
  });
});
