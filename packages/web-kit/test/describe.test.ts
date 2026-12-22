import { beforeEach, describe, expect, it } from 'vitest';
import { explainReasons, explainResult, explainState, useLang } from '../src/index.ts';

beforeEach(() => {
  useLang('en');
});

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
});

describe('Spanish explanations', () => {
  it('explains results and states in the page language', () => {
    useLang('es');
    expect(explainState('safe')).toMatch(/está a salvo/);
    expect(explainResult({ status: 'no_confirmed_match' }, 'Albergue Norte')).toMatch(
      /^Albergue Norte no puede confirmar/,
    );
  });

  it('explains reason codes in Spanish when asked', () => {
    expect(explainReasons(['given_nickname', 'surname_exact', 'age_consistent'], 'es')).toBe(
      'el nombre coincide con un apodo común, el apellido es el mismo y la edad coincide',
    );
  });
});
