import { describe, expect, it } from 'vitest';
import {
  aboutAge,
  ageRange,
  exactAge,
  matchPerson,
  rankCandidates,
  type PersonDescriptor,
} from '../src/index.ts';

const person = (p: PersonDescriptor): PersonDescriptor => p;

describe('matchPerson: what a family says against what a shelter wrote down', () => {
  it('finds "Lupe Hernández, about 65–70" for "María Guadalupe Hernández López, 67"', () => {
    const query = person({
      givenNames: 'María Guadalupe',
      firstSurname: 'Hernández',
      secondSurname: 'López',
      age: exactAge(67),
      sex: 'female',
    });
    const onList = person({ givenNames: 'Lupe', firstSurname: 'Hernandez', age: ageRange(65, 70) });

    const result = matchPerson(query, onList);

    expect(result.band).toBe('strong');
    expect(result.reasons).toEqual(['given_nickname', 'surname_exact', 'age_consistent']);
  });

  it('survives the spellings a volunteer hears: "Ximena Báez Quiroz" written as "Jimena Vaes Kiroz"', () => {
    const result = matchPerson(
      person({ givenNames: 'Ximena', firstSurname: 'Báez', secondSurname: 'Quiroz', age: exactAge(34) }),
      person({ givenNames: 'Jimena', firstSurname: 'Vaes', secondSurname: 'Kiroz', age: ageRange(30, 35) }),
    );
    expect(result.band).toBe('strong');
    expect(result.reasons).toContain('given_phonetic');
    expect(result.reasons).toContain('surname_phonetic');
    expect(result.reasons).toContain('second_surname_match');
  });

  it('never confuses Hernández with Fernández', () => {
    const result = matchPerson(
      person({ givenNames: 'Juan', firstSurname: 'Hernández', age: exactAge(40) }),
      person({ givenNames: 'Juan', firstSurname: 'Fernández', age: exactAge(40) }),
    );
    expect(result.band).toBe('none');
    expect(result.reasons).toContain('surname_mismatch');
  });

  it('keeps a father and his son apart when they share a name', () => {
    const result = matchPerson(
      person({ givenNames: 'Juan', firstSurname: 'Pérez', secondSurname: 'Soto', age: exactAge(8) }),
      person({ givenNames: 'Juan', firstSurname: 'Perez', secondSurname: 'Soto', age: exactAge(45) }),
    );
    expect(result).toEqual({ score: 0, band: 'none', reasons: ['age_conflict'] });
  });

  it('treats a few years between children as a different child', () => {
    const result = matchPerson(
      person({ givenNames: 'Sofía', firstSurname: 'Ramírez', age: exactAge(4) }),
      person({ givenNames: 'Sofia', firstSurname: 'Ramirez', age: exactAge(9) }),
    );
    expect(result.band).toBe('none');
  });

  it('allows a guessed adult age to be a few years off, with a lower score', () => {
    const result = matchPerson(
      person({ givenNames: 'Rosa', firstSurname: 'Martínez', age: exactAge(70) }),
      person({ givenNames: 'Rosa', firstSurname: 'Martinez', age: aboutAge(62) }),
    );
    expect(result.reasons).toContain('age_uncertain');
    expect(result.band).toBe('possible');
  });

  it('refuses a match when the sex recorded differs', () => {
    const result = matchPerson(
      person({ givenNames: 'Guadalupe', firstSurname: 'Ortiz', sex: 'female' }),
      person({ givenNames: 'Guadalupe', firstSurname: 'Ortiz', sex: 'male' }),
    );
    expect(result).toEqual({ score: 0, band: 'none', reasons: ['sex_conflict'] });
  });

  it('reads surnames written in the other order', () => {
    const result = matchPerson(
      person({ givenNames: 'Ana', firstSurname: 'Torres', secondSurname: 'Vega', age: exactAge(29) }),
      person({ givenNames: 'Ana', firstSurname: 'Vega', secondSurname: 'Torres', age: exactAge(29) }),
    );
    expect(result.reasons).toContain('surnames_swapped');
    expect(result.band).not.toBe('none');
  });

  it('ignores particles: "Juan de la Cruz" is "Juan Cruz"', () => {
    const result = matchPerson(
      person({ givenNames: 'Juan', firstSurname: 'de la Cruz', age: exactAge(51) }),
      person({ givenNames: 'Juan', firstSurname: 'Cruz', age: exactAge(52) }),
    );
    expect(result.band).toBe('strong');
  });

  it('never calls an initial a strong match', () => {
    const result = matchPerson(
      person({ givenNames: 'José', firstSurname: 'Pérez', secondSurname: 'López', age: exactAge(60) }),
      person({ givenNames: 'J.', firstSurname: 'Perez', secondSurname: 'Lopez', age: exactAge(60) }),
    );
    expect(result.band).toBe('possible');
    expect(result.reasons).toContain('given_initial');
  });

  it('needs something besides the name for a strong match', () => {
    const result = matchPerson(
      person({ givenNames: 'Carmen', firstSurname: 'Ruiz' }),
      person({ givenNames: 'Carmen', firstSurname: 'Ruiz' }),
    );
    expect(result.score).toBe(1);
    expect(result.band).toBe('possible');
    expect(result.reasons).toContain('age_unknown');
  });

  it('lets a shared hometown back up a name when nobody knows the age', () => {
    const result = matchPerson(
      person({ givenNames: 'Carmen', firstSurname: 'Ruiz', hometown: 'San Gregorio Atlapulco' }),
      person({ givenNames: 'Carmen', firstSurname: 'Ruiz', hometown: 'san gregorio atlapulco' }),
    );
    expect(result.band).toBe('strong');
    expect(result.reasons).toContain('hometown_match');
  });

  it('lowers the score when the second surname disagrees', () => {
    const agree = matchPerson(
      person({ givenNames: 'Luis', firstSurname: 'Mora', secondSurname: 'Díaz', age: exactAge(30) }),
      person({ givenNames: 'Luis', firstSurname: 'Mora', secondSurname: 'Diaz', age: exactAge(30) }),
    );
    const disagree = matchPerson(
      person({ givenNames: 'Luis', firstSurname: 'Mora', secondSurname: 'Díaz', age: exactAge(30) }),
      person({ givenNames: 'Luis', firstSurname: 'Mora', secondSurname: 'Campos', age: exactAge(30) }),
    );
    expect(disagree.score).toBeLessThan(agree.score);
    expect(disagree.reasons).toContain('second_surname_mismatch');
    expect(disagree.band).toBe('possible');
  });

  it('does not match a different given name with the same surnames (siblings)', () => {
    const result = matchPerson(
      person({ givenNames: 'Pedro', firstSurname: 'Salas', secondSurname: 'Nava', age: exactAge(30) }),
      person({ givenNames: 'Pablo', firstSurname: 'Salas', secondSurname: 'Nava', age: exactAge(31) }),
    );
    expect(result.band).toBe('none');
    expect(result.reasons).toContain('given_mismatch');
  });

  it('accepts a handwriting slip in a surname', () => {
    const result = matchPerson(
      person({ givenNames: 'Elena', firstSurname: 'Hernández', age: exactAge(44) }),
      person({ givenNames: 'Elena', firstSurname: 'Hernandex', age: exactAge(44) }),
    );
    expect(result.reasons).toContain('surname_fuzzy');
    expect(result.band).not.toBe('none');
  });

  it('works for English names and nicknames too', () => {
    const result = matchPerson(
      person({ givenNames: 'William', firstSurname: 'Johnson', age: exactAge(72) }),
      person({ givenNames: 'Bill', firstSurname: 'Johnson', age: aboutAge(70) }),
    );
    expect(result.band).toBe('strong');
  });

  it('cannot tell much without a surname on the list', () => {
    const result = matchPerson(
      person({ givenNames: 'Rosa', firstSurname: 'Luna', age: exactAge(50) }),
      person({ givenNames: 'Rosa', age: exactAge(50) }),
    );
    expect(result.band).toBe('none');
    expect(result.reasons).toContain('surname_missing');
  });

  it('is deterministic', () => {
    const q = person({ givenNames: 'Ma. Concepción', firstSurname: 'Gómez', age: exactAge(80) });
    const c = person({ givenNames: 'Conchita', firstSurname: 'Gomez', age: aboutAge(80) });
    expect(matchPerson(q, c)).toEqual(matchPerson(q, c));
    expect(matchPerson(q, c).band).toBe('strong');
  });
});

describe('rankCandidates', () => {
  const list = [
    { id: 'a', person: person({ givenNames: 'Lupe', firstSurname: 'Hernández', age: aboutAge(68) }) },
    { id: 'b', person: person({ givenNames: 'Guadalupe', firstSurname: 'Fernández', age: aboutAge(68) }) },
    { id: 'c', person: person({ givenNames: 'María', firstSurname: 'Hernández', age: aboutAge(30) }) },
    { id: 'd', person: person({ givenNames: 'Guadalupe', firstSurname: 'Hernandes', age: exactAge(66) }) },
  ];

  it('returns only real candidates, strongest first', () => {
    const ranked = rankCandidates(
      person({ givenNames: 'María Guadalupe', firstSurname: 'Hernández', age: exactAge(67) }),
      list,
    );
    // An exact surname weighs more than an exact given name: "Lupe Hernández" first.
    expect(ranked.map((r) => r.id)).toEqual(['a', 'd']);
    expect(ranked.every((r) => r.band === 'strong')).toBe(true);
  });

  it('caps how many come back', () => {
    const many = Array.from({ length: 10 }, (_, i) => ({
      id: i,
      person: person({ givenNames: 'Juan', firstSurname: 'López', age: exactAge(40) }),
    }));
    expect(rankCandidates(person({ givenNames: 'Juan', firstSurname: 'López' }), many, 2)).toHaveLength(2);
  });
});
