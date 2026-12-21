import { describe, expect, it } from 'vitest';
import {
  draftToPerson,
  parseAgeText,
  parseSex,
  rowsFromText,
  splitFullName,
} from '../../src/domain/intake.ts';

describe('parseAgeText: ages as people write them', () => {
  it.each([
    ['68', { kind: 'exact', years: 68 }],
    ['68 años', { kind: 'exact', years: 68 }],
    ['65-70', { kind: 'range', min: 65, max: 70 }],
    ['70 a 65', { kind: 'range', min: 65, max: 70 }],
    ['65 to 70', { kind: 'range', min: 65, max: 70 }],
    ['~70', { kind: 'range', min: 67, max: 73 }],
    ['aprox. 70', { kind: 'range', min: 67, max: 73 }],
    ['como 70', { kind: 'range', min: 67, max: 73 }],
    ['about 7', { kind: 'range', min: 4, max: 10 }],
    ['30?', { kind: 'range', min: 27, max: 33 }],
  ])('%s', (text, age) => {
    expect(parseAgeText(text)).toEqual(age);
  });

  it.each(['', 'adulto', '200', '20-300'])('nothing sensible in %j', (text) => {
    expect(parseAgeText(text)).toBeUndefined();
  });
});

describe('parseSex', () => {
  it('reads common words and leaves a lone M unknown', () => {
    expect(['F', 'mujer', 'Female', 'fem.'].map(parseSex)).toEqual(['female', 'female', 'female', 'female']);
    expect(['H', 'hombre', 'male', 'varón'].map(parseSex)).toEqual(['male', 'male', 'male', 'male']);
    expect(parseSex('M')).toBeUndefined();
    expect(parseSex('')).toBeUndefined();
  });
});

describe('splitFullName', () => {
  it('splits Spanish names, keeping particles with their surname', () => {
    expect(splitFullName('María Guadalupe Hernández López')).toEqual({
      givenNames: 'María Guadalupe',
      firstSurname: 'Hernández',
      secondSurname: 'López',
    });
    expect(splitFullName('Juan de la Cruz')).toEqual({
      givenNames: 'Juan',
      firstSurname: 'de la Cruz',
      secondSurname: '',
    });
    expect(splitFullName('Juan de la Cruz Pérez')).toEqual({
      givenNames: 'Juan',
      firstSurname: 'de la Cruz',
      secondSurname: 'Pérez',
    });
    // Compound surnames ("Ponce de León") and given names with particles ("María de los Ángeles")
    // cannot be told apart by rules: staff see the raw line and correct the split.
    expect(splitFullName('Ana Ponce de León Ruiz').secondSurname).toBe('Ruiz');
    expect(splitFullName('Lupe Hernandes')).toEqual({
      givenNames: 'Lupe',
      firstSurname: 'Hernandes',
      secondSurname: '',
    });
    expect(splitFullName('Rosa')).toEqual({ givenNames: 'Rosa', firstSurname: '', secondSurname: '' });
    expect(splitFullName('  ')).toEqual({ givenNames: '', firstSurname: '', secondSurname: '' });
  });
});

describe('rowsFromText: a pasted list with no model', () => {
  it('reads one person per line, in any order of age, sex and hometown', () => {
    const rows = rowsFromText(
      '1. Lupe Hernandes, ~68, F, San Juan de Aragón\n- José Ángel Ruiz Mora; 41; H\n\nSofía Ramírez - 7 - con su tía - niña',
    );
    expect(rows).toEqual([
      {
        raw: 'Lupe Hernandes, ~68, F, San Juan de Aragón',
        givenNames: 'Lupe',
        firstSurname: 'Hernandes',
        secondSurname: '',
        ageText: '~68',
        sex: 'F',
        hometown: 'San Juan de Aragón',
        note: '',
      },
      {
        raw: 'José Ángel Ruiz Mora; 41; H',
        givenNames: 'José Ángel',
        firstSurname: 'Ruiz',
        secondSurname: 'Mora',
        ageText: '41',
        sex: 'H',
        hometown: '',
        note: '',
      },
      {
        raw: 'Sofía Ramírez - 7 - con su tía - niña',
        givenNames: 'Sofía',
        firstSurname: 'Ramírez',
        secondSurname: '',
        ageText: '7',
        sex: '',
        hometown: 'con su tía',
        note: 'niña',
      },
    ]);
  });

  it('caps very long lists', () => {
    expect(rowsFromText(Array.from({ length: 80 }, (_, i) => `Persona ${i}`).join('\n'))).toHaveLength(60);
  });
});

describe('draftToPerson', () => {
  it('turns a reviewed row into a person, or refuses a row with no name', () => {
    const [row] = rowsFromText('Lupe Hernandes, ~68, F, San Juan de Aragón');
    expect(draftToPerson(row!)).toEqual({
      ok: true,
      person: {
        givenNames: 'Lupe',
        firstSurname: 'Hernandes',
        secondSurname: undefined,
        age: { kind: 'range', min: 65, max: 71 },
        sex: 'female',
        hometown: 'San Juan de Aragón',
      },
    });
    expect(draftToPerson({ ...row!, givenNames: ' ' })).toEqual({ ok: false, reason: 'no_name' });
  });
});
