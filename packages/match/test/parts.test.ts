import { describe, expect, it } from 'vitest';
import {
  ageBounds,
  aboutAge,
  areNicknameForms,
  assessQuery,
  comparePhrases,
  compareTokens,
  exactAge,
  foldText,
  isMinor,
  jaroWinkler,
  mayBeMinor,
  ageRange,
  nameTokens,
  phoneticKey,
} from '../src/index.ts';

describe('foldText and nameTokens', () => {
  it('removes accents, ñ and punctuation', () => {
    expect(foldText('  MUÑOZ-Peña,  José  ')).toBe('munoz pena jose');
  });

  it('drops particles and expands record abbreviations', () => {
    expect(nameTokens('Ma. de los Ángeles')).toEqual(['maria', 'angeles']);
    expect(nameTokens('Fco. Javier')).toEqual(['francisco', 'javier']);
    expect(nameTokens('JMa')).toEqual(['jose', 'maria']);
    expect(nameTokens('Ponce de León')).toEqual(['ponce', 'leon']);
  });

  it('is safe for names that look like object keys', () => {
    expect(nameTokens('constructor toString')).toEqual(['constructor', 'tostring']);
    expect(areNicknameForms('constructor', 'tostring')).toBe(false);
  });
});

describe('phoneticKey', () => {
  it.each([
    ['hernandez', 'ernandes'],
    ['ximena', 'jimena'],
    ['yolanda', 'llolanda'],
    ['baez', 'vaes'],
    ['quiroz', 'kiros'],
    ['gimenez', 'jimenez'],
    ['guillermo', 'guiyermo'],
    ['eloy', 'eloi'],
    ['ybarra', 'ibarra'],
    ['cecilia', 'sesilia'],
    ['philip', 'filip'],
    ['walter', 'ualter'],
  ])('%s sounds like %s', (a, b) => {
    expect(phoneticKey(a)).toBe(phoneticKey(b));
  });

  it.each([
    ['hernandez', 'fernandez'],
    ['charo', 'karo'],
    ['miguel', 'mijel'],
  ])('%s does not sound like %s', (a, b) => {
    expect(phoneticKey(a)).not.toBe(phoneticKey(b));
  });

  it('spells x inside a word as ks', () => {
    expect(phoneticKey('alexis')).toBe('aleksis');
  });
});

describe('jaroWinkler', () => {
  it('scores identical, empty and unrelated strings', () => {
    expect(jaroWinkler('rosa', 'rosa')).toBe(1);
    expect(jaroWinkler('', 'rosa')).toBe(0);
    expect(jaroWinkler('abc', 'xyz')).toBe(0);
  });

  it('rewards a shared beginning', () => {
    expect(jaroWinkler('martha', 'marhta')).toBeCloseTo(0.961, 3);
  });
});

describe('areNicknameForms', () => {
  it('links a nickname to its name, and two nicknames of one name', () => {
    expect(areNicknameForms('lupe', 'guadalupe')).toBe(true);
    expect(areNicknameForms('guadalupe', 'lupe')).toBe(true);
    expect(areNicknameForms('lupe', 'lupita')).toBe(true);
    expect(areNicknameForms('beto', 'humberto')).toBe(true);
  });

  it('never links two full names through a shared nickname', () => {
    expect(areNicknameForms('alberto', 'roberto')).toBe(false);
  });
});

describe('compareTokens and comparePhrases', () => {
  it('ranks the kinds of agreement', () => {
    expect(compareTokens('rosa', 'rosa', 'given')).toEqual({ score: 1, how: 'exact' });
    expect(compareTokens('pepe', 'jose', 'given')).toEqual({ score: 0.95, how: 'nickname' });
    expect(compareTokens('pepe', 'jose', 'surname').how).toBe('none');
    expect(compareTokens('j', 'jose', 'given')).toEqual({ score: 0.8, how: 'initial' });
    expect(compareTokens('j', 'pedro', 'given')).toEqual({ score: 0, how: 'none' });
  });

  it('pairs tokens one to one over the shorter phrase', () => {
    expect(comparePhrases(['maria', 'guadalupe'], ['lupe'], 'given')).toEqual({
      score: 0.95,
      how: 'nickname',
    });
    expect(comparePhrases(['maria', 'elena'], ['maria', 'teresa'], 'given').score).toBeLessThan(0.75);
    expect(comparePhrases([], ['x'], 'given')).toEqual({ score: 0, how: 'none' });
  });
});

describe('ages', () => {
  it('reads bounds and minors', () => {
    expect(ageBounds(exactAge(7))).toEqual({ min: 7, max: 7 });
    expect(ageBounds(aboutAge(2))).toEqual({ min: 0, max: 5 });
    expect(isMinor(exactAge(17))).toBe(true);
    expect(isMinor(ageRange(16, 19))).toBe(false);
    expect(mayBeMinor(ageRange(16, 19))).toBe(true);
    expect(isMinor(undefined)).toBe(false);
    expect(mayBeMinor(undefined)).toBe(false);
  });
});

describe('assessQuery', () => {
  it('needs a full given name and a full surname', () => {
    expect(assessQuery({ givenNames: 'Rosa', firstSurname: 'Luna' })).toEqual({ ok: true, missing: [] });
    expect(assessQuery({ givenNames: 'R.', firstSurname: 'L.' })).toEqual({
      ok: false,
      missing: ['given_name', 'surname'],
    });
    expect(assessQuery({ givenNames: 'Rosa', secondSurname: 'Luna' }).ok).toBe(true);
    expect(assessQuery({ givenNames: 'Rosa' }).missing).toEqual(['surname']);
  });
});
