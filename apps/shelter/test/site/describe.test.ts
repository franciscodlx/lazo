import { describe, expect, it } from 'vitest';
import { explainReasons, explainResult, explainState } from '../../site/src/lib/describe.ts';
import { describeSought } from '../../site/src/lib/contact-form.ts';
import { refusal, toQuery } from '../../site/src/lib/shelter-page.ts';
import { ApiError } from '../../site/src/lib/api.ts';

describe('plain-language explanations', () => {
  it('joins reason codes into one sentence', () => {
    expect(explainReasons(['given_nickname', 'surname_exact', 'age_consistent'])).toBe(
      'the given name matches a common nickname, the surname is the same and the age fits',
    );
    expect(explainReasons(['surname_exact'])).toBe('the surname is the same');
    expect(explainReasons([])).toBe('');
  });

  it('never says "she is here", even for a strong match', () => {
    const strong = explainResult(
      { status: 'possible_match', candidates: [{ ref: 'r', band: 'strong', reasons: [] }] },
      'Albergue Norte',
    );
    const possible = explainResult(
      { status: 'possible_match', candidates: [{ ref: 'r', band: 'possible', reasons: [] }] },
      'Albergue Norte',
    );
    for (const text of [strong, possible]) {
      expect(text).toMatch(/may be|could be/);
      expect(text).not.toMatch(/is here|found/i);
    }
    expect(explainResult({ status: 'no_confirmed_match' }, 'X')).toMatch(/leave a request/);
    expect(explainResult({ status: 'refused', missing: ['surname'] }, 'X')).toMatch(/full surname/);
  });

  it('keeps request states coarse', () => {
    expect(explainState('waiting')).toMatch(/open/);
    expect(explainState('reply')).toMatch(/chose to answer/);
    expect(explainState('safe')).toMatch(/safe/);
    expect(explainState('closed')).toMatch(/closed/);
  });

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
