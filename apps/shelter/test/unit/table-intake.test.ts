import { describe, expect, it } from 'vitest';
import { draftToPerson, rowsFromTable, rowsFromText, splitDelimited } from '../../src/domain/intake.ts';

describe('splitDelimited', () => {
  it('honours quotes, doubled quotes and delimiters inside quotes', () => {
    expect(splitDelimited('"Hernández, Lupe",68,"dice ""Lupita"""', ',')).toEqual([
      'Hernández, Lupe',
      '68',
      'dice "Lupita"',
    ]);
    expect(splitDelimited('a\t\tc', '\t')).toEqual(['a', '', 'c']);
  });
});

describe('rowsFromTable', () => {
  it('reads cells pasted from Excel (tabs) with Spanish headers', () => {
    const rows = rowsFromTable(
      'Nombre\tApellido paterno\tApellido materno\tEdad\tSexo\tColonia\n' +
        'María Guadalupe\tHernandes\tLópez\t~68\tF\tSan Juan de Aragón\n' +
        'José Ángel\tRuiz\t\t41\tM\t\n',
    );
    expect(rows).toEqual([
      {
        raw: 'María Guadalupe\tHernandes\tLópez\t~68\tF\tSan Juan de Aragón',
        givenNames: 'María Guadalupe',
        firstSurname: 'Hernandes',
        secondSurname: 'López',
        ageText: '~68',
        sex: 'female',
        hometown: 'San Juan de Aragón',
        note: '',
      },
      expect.objectContaining({ givenNames: 'José Ángel', firstSurname: 'Ruiz', ageText: '41', sex: 'male' }),
    ]);
  });

  it('reads a CSV saved by Excel in Spanish (semicolons, BOM, CRLF) with one name column', () => {
    const rows = rowsFromTable(
      '\uFEFFNombre completo;Edad;Observaciones\r\nLupe Hernandes López;68;con su nieto\r\n',
    );
    expect(rows).toEqual([
      expect.objectContaining({
        givenNames: 'Lupe',
        firstSurname: 'Hernandes',
        secondSurname: 'López',
        ageText: '68',
        note: 'con su nieto',
      }),
    ]);
  });

  it('reads an English CSV with quotes, a combined surnames column and unknown columns kept as notes', () => {
    const rows = rowsFromTable(
      'First name,Surnames,Age,Bed,Notes\n"Ana Sofía","Báez Quiroz",34,B-12,"arrived 03:00, alone"\n',
    );
    expect(rows).toEqual([
      expect.objectContaining({
        givenNames: 'Ana Sofía',
        firstSurname: 'Báez',
        secondSurname: 'Quiroz',
        note: 'arrived 03:00, alone, Bed: B-12',
      }),
    ]);
    const first = rows?.[0];
    if (first === undefined) throw new Error('no row');
    expect(draftToPerson(first)).toMatchObject({ ok: true, person: { givenNames: 'Ana Sofía' } });
  });

  it('is not a table without a name column, a second known column, or a body', () => {
    expect(rowsFromTable('Edad,Sexo\n68,F')).toBeUndefined();
    expect(rowsFromTable('Nombre,Cama\nLupe,12')).toBeUndefined();
    expect(rowsFromTable('Nombre,Edad')).toBeUndefined();
    expect(rowsFromTable('Lupe Hernandes, ~68, F, San Juan de Aragón')).toBeUndefined();
  });

  it('takes up to 300 rows, more than a photo or a typed list', () => {
    const body = Array.from({ length: 320 }, (_v, i) => `Persona ${i},${20 + (i % 60)}`).join('\n');
    expect(rowsFromTable(`Nombre,Edad\n${body}`)).toHaveLength(300);
  });

  it('free-text lists keep their own reader', () => {
    expect(rowsFromText('Lupe Hernandes, ~68, F, San Juan de Aragón')[0]).toMatchObject({
      givenNames: 'Lupe',
      firstSurname: 'Hernandes',
    });
    expect(rowsFromText('Nombre\tEdad\nLupe\t68')[0]).toMatchObject({ givenNames: 'Lupe', ageText: '68' });
  });
});
