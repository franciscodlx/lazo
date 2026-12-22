import { aboutAge, ageRange, exactAge, type Age, type PersonDescriptor, type Sex } from '@lazo/match';

/**
 * One line read from a paper list, a voice note or pasted text, before staff confirm it. Drafts
 * are never saved by themselves: a person reviews every row (ADR 0010).
 */
export interface DraftRow {
  /** The line as it was read, so staff can compare it with what the reader understood. */
  readonly raw: string;
  readonly givenNames: string;
  readonly firstSurname: string;
  readonly secondSurname: string;
  /** The age as written: "68", "65-70", "~70", "about 70", "como 70", "" when unknown. */
  readonly ageText: string;
  /** "female", "male" or "" when the line does not say. */
  readonly sex: string;
  readonly hometown: string;
  /** Anything else on the line: "transferred to hospital", "with her son". */
  readonly note: string;
}

export const INTAKE_LIMITS = {
  rows: 60,
  textChars: 4000,
  /** A spreadsheet (CSV, or cells pasted from Excel) is read by rules, so it may be longer. */
  tableRows: 300,
  tableChars: 40_000,
  imageBytes: 8 * 1024 * 1024,
  voiceSeconds: 120,
} as const;

/**
 * Reads the ages people write on lists. Returns undefined when nothing sensible is written.
 *   "68", "68 años", "68 yrs"           → 68
 *   "65-70", "65 a 70", "65 to 70"       → 65–70
 *   "~70", "aprox. 70", "about 70", "como 70", "70?" → about 70 (67–73)
 */
export function parseAgeText(text: string): Age | undefined {
  const folded = text
    .normalize('NFD')
    .replace(/\p{M}+/gu, '')
    .toLowerCase()
    .trim();
  if (folded.length === 0) return undefined;

  const range = /(\d{1,3})\s*(?:-|–|a|to|y)\s*(\d{1,3})/.exec(folded);
  if (range !== null) {
    const [min, max] = [Number(range[1]), Number(range[2])].sort((a, b) => a - b) as [number, number];
    return valid(max) ? ageRange(min, max) : undefined;
  }
  const number = /(\d{1,3})/.exec(folded);
  if (number === null) return undefined;
  const years = Number(number[1]);
  if (!valid(years)) return undefined;
  const approximate = /~|aprox|about|around|como|unos|unas|cerca|\?|ca\.?\s/.test(folded);
  return approximate ? aboutAge(years) : exactAge(years);
}

function valid(years: number): boolean {
  return Number.isInteger(years) && years >= 0 && years <= 120;
}

/** How a list writes sex with one letter: F/M (femenino/masculino) or H/M (hombre/mujer). */
export type SexLetters = 'FM' | 'HM';

const foldSex = (text: string) =>
  text
    .normalize('NFD')
    .replace(/\p{M}+/gu, '')
    .trim()
    .toLowerCase()
    .replace(/\.$/, '');

/**
 * Reads the convention from the list itself (ADR 0016): an "F" anywhere means F/M, an "H" means H/M.
 * Both or neither: unknown, and a lone "M" stays unknown.
 */
export function sexLetters(cells: readonly string[]): SexLetters | undefined {
  const letters = new Set(cells.map(foldSex));
  const f = letters.has('f');
  const h = letters.has('h');
  return f === h ? undefined : f ? 'FM' : 'HM';
}

/**
 * The sex written on a line. A lone "M" means male on an F/M list and "mujer" on an H/M list; with
 * no way to tell it stays unknown and staff fill it in: a wrong sex would block a real match.
 */
export function parseSex(text: string, letters?: SexLetters): Sex | undefined {
  const folded = foldSex(text);
  if (folded === 'm') return letters === 'FM' ? 'male' : letters === 'HM' ? 'female' : undefined;
  if (['f', 'female', 'woman', 'mujer', 'femenino', 'fem'].includes(folded)) return 'female';
  if (['male', 'man', 'hombre', 'masculino', 'masc', 'varon', 'h', 'v'].includes(folded)) return 'male';
  return undefined;
}

/** What staff will confirm: the draft turned into a person, or why it cannot be one. */
export type DraftPerson =
  | { readonly ok: true; readonly person: PersonDescriptor }
  | { readonly ok: false; readonly reason: 'no_name' };

export function draftToPerson(row: DraftRow): DraftPerson {
  const blank = (text: string) => (text.trim().length === 0 ? undefined : text.trim().slice(0, 60));
  const givenNames = blank(row.givenNames);
  if (givenNames === undefined) return { ok: false, reason: 'no_name' };
  return {
    ok: true,
    person: {
      givenNames,
      firstSurname: blank(row.firstSurname),
      secondSurname: blank(row.secondSurname),
      age: parseAgeText(row.ageText),
      sex: parseSex(row.sex),
      hometown: blank(row.hometown),
    },
  };
}

/** Abbreviations of given names on Mexican records (Ma. = María, Gpe. = Guadalupe…). */
const GIVEN_ABBREVIATIONS = new Set([
  'ma.',
  'ma',
  'gpe.',
  'gpe',
  'fco.',
  'fco',
  'ma.del',
  'ant.',
  'jos.',
  'ma.de',
]);

const PARTICLES = new Set(['de', 'del', 'la', 'las', 'los', 'y', 'van', 'von', 'da', 'dos']);

/**
 * Splits "María Guadalupe Hernández López" the way Spanish names are usually written: the last
 * two words are the surnames, the rest the given names. Particles stay with their surname
 * ("Juan de la Cruz"). Two words are a given name and one surname. Rules cannot tell a compound
 * surname ("Ponce de León") from a given name with particles ("María de los Ángeles"): staff see
 * the raw line next to the split and correct it.
 */
export function splitFullName(
  fullName: string,
): Pick<DraftRow, 'givenNames' | 'firstSurname' | 'secondSurname'> {
  const words = fullName
    .trim()
    .split(/\s+/)
    .filter((w) => w.length > 0);
  // Group particles with the word that follows them: ["de la", "Cruz"] → "de la Cruz".
  const parts: string[] = [];
  let pending: string[] = [];
  for (const word of words) {
    if (PARTICLES.has(word.toLowerCase()) && parts.length > 0) {
      pending.push(word);
      continue;
    }
    parts.push([...pending, word].join(' '));
    pending = [];
  }
  if (pending.length > 0) parts.push(pending.join(' '));

  // "Ma.", "Gpe.", "Fco." right after the first name are part of it: "Rosa Ma. Luna" is Rosa María.
  let given = 1;
  while (given < parts.length - 1 && GIVEN_ABBREVIATIONS.has((parts[given] ?? '').toLowerCase())) given++;
  given = Math.max(given, parts.length - 2);
  const rest = parts.slice(given);
  return {
    givenNames: parts.slice(0, given).join(' '),
    firstSurname: rest[0] ?? '',
    secondSurname: rest[1] ?? '',
  };
}

/**
 * A typed or pasted list, read by rules with no model: one person per line, the name first, then
 * any of age, sex and hometown separated by commas, semicolons, tabs or " - ".
 *   "Lupe Hernandes, ~68, F, San Juan de Aragón"
 */
export function rowsFromText(text: string): DraftRow[] {
  const table = rowsFromTable(text);
  if (table !== undefined) return table;
  const lines = text
    .split(/\r?\n/)
    .map((line) => line.replace(/^\s*(?:\d+[.)]|[-*•])\s*/, '').trim())
    .filter((line) => line.length > 0)
    .map((raw) => ({ raw, parts: raw.split(/\s*[,;\t]\s*|\s+[-–—]\s+/) }))
    // A line is a person only if it starts with something shaped like a name (ADR 0016):
    // "Hoy la comida es a las 14:00 en el patio" is a notice, not a resident.
    // A line with no name but other details ("— ~60, F") stays: staff complete it (no_name).
    .filter(({ parts }) =>
      (parts[0] ?? '').trim() === '' ? parts.length > 1 : looksLikeName(parts[0] ?? ''),
    )
    .slice(0, INTAKE_LIMITS.rows);
  const letters = sexLetters(lines.flatMap(({ parts }) => parts.slice(1)));
  return lines.map(({ raw, parts }) => {
    const [name = '', ...rest] = parts;
    const row = { raw, ...splitFullName(name), ageText: '', sex: '', hometown: '', note: '' };
    const notes: string[] = [];
    for (const part of rest.filter((p) => p.length > 0)) {
      const sex = parseSex(part, letters);
      if (row.ageText === '' && parseAgeText(part) !== undefined) row.ageText = part;
      else if (row.sex === '' && sex !== undefined) row.sex = sex;
      // An "M" nobody can read stays out of the hometown: staff see it in the note.
      else if (foldSex(part) === 'm') notes.push(`${part} (?)`);
      else if (row.hometown === '') row.hometown = part;
      else notes.push(part);
    }
    return { ...row, note: notes.join(', ') };
  });
}

/** 1–6 words, no digits, no colon: a name, not a sentence or a time. */
export function looksLikeName(text: string): boolean {
  const words = text
    .trim()
    .split(/\s+/)
    .filter((w) => w.length > 0);
  return words.length >= 1 && words.length <= 6 && !/[\d:]/.test(text);
}

type Column = 'full' | 'given' | 'first' | 'second' | 'surnames' | 'age' | 'sex' | 'hometown' | 'note';

/** Header words staff use, folded (no accents, lower case, single spaces). */
const HEADERS: Readonly<Record<string, Column>> = {
  'nombre completo': 'full',
  'nombre y apellidos': 'full',
  'nombre y apellido': 'full',
  'full name': 'full',
  name: 'full',
  persona: 'full',
  nombre: 'given',
  nombres: 'given',
  'nombre s': 'given',
  'given name': 'given',
  'given names': 'given',
  'first name': 'given',
  'apellido paterno': 'first',
  'primer apellido': 'first',
  apellido: 'first',
  surname: 'first',
  'last name': 'first',
  'family name': 'first',
  'apellido materno': 'second',
  'segundo apellido': 'second',
  'second surname': 'second',
  apellidos: 'surnames',
  surnames: 'surnames',
  edad: 'age',
  age: 'age',
  anos: 'age',
  'edad aprox': 'age',
  'edad aproximada': 'age',
  sexo: 'sex',
  sex: 'sex',
  genero: 'sex',
  gender: 'sex',
  procedencia: 'hometown',
  origen: 'hometown',
  'lugar de origen': 'hometown',
  colonia: 'hometown',
  municipio: 'hometown',
  alcaldia: 'hometown',
  domicilio: 'hometown',
  hometown: 'hometown',
  from: 'hometown',
  notas: 'note',
  nota: 'note',
  observaciones: 'note',
  comentarios: 'note',
  notes: 'note',
  note: 'note',
};

const foldHeader = (text: string) =>
  text
    .normalize('NFD')
    .replace(/\p{M}+/gu, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, ' ')
    .trim();

/** Splits one line of delimited text, honouring double quotes ("a, b" and "" inside quotes). */
export function splitDelimited(line: string, delimiter: string): string[] {
  const cells: string[] = [];
  let cell = '';
  let quoted = false;
  for (let i = 0; i < line.length; i++) {
    const char = line.charAt(i);
    if (quoted) {
      if (char === '"' && line.charAt(i + 1) === '"') {
        cell += '"';
        i++;
      } else if (char === '"') quoted = false;
      else cell += char;
    } else if (char === '"' && cell.trim() === '') {
      quoted = true;
      cell = '';
    } else if (char === delimiter) {
      cells.push(cell.trim());
      cell = '';
    } else cell += char;
  }
  cells.push(cell.trim());
  return cells;
}

/**
 * Reads a spreadsheet: CSV (comma or semicolon, as Excel saves it in Spanish) or cells pasted from
 * Excel or Google Sheets (tabs). The first line must be a header naming at least a name column
 * (full name or given name); unknown columns go to the note. Returns undefined when the text is not
 * such a table, so free-text lists keep their own reader. No model is involved (ADR 0015).
 */
export function rowsFromTable(text: string): DraftRow[] | undefined {
  const lines = text
    .replace(/^\uFEFF/, '')
    .split(/\r?\n/)
    .filter((line) => line.trim().length > 0);
  const [header, ...body] = lines;
  if (header === undefined || body.length === 0) return undefined;
  const delimiter = ['\t', ';', ','].find((d) => splitDelimited(header, d).length >= 2);
  if (delimiter === undefined) return undefined;
  const names = splitDelimited(header, delimiter);
  const columns = names.map((name) => HEADERS[foldHeader(name)]);
  if (!columns.includes('full') && !columns.includes('given')) return undefined;
  if (columns.filter((c) => c !== undefined).length < 2) return undefined;
  const sexColumn = columns.indexOf('sex');
  const letters = sexLetters(body.map((raw) => splitDelimited(raw, delimiter)[sexColumn] ?? ''));
  return body.slice(0, INTAKE_LIMITS.tableRows).map((raw) => {
    const cells = splitDelimited(raw, delimiter);
    const get = (column: Column) =>
      cells
        .filter((_cell, i) => columns[i] === column)
        .join(' ')
        .trim();
    const full = get('full');
    const surnames = splitFullName(`x ${get('surnames')}`);
    const name =
      full.length > 0
        ? splitFullName(full)
        : {
            givenNames: get('given'),
            firstSurname: get('first') || surnames.firstSurname,
            secondSurname: get('second') || surnames.secondSurname,
          };
    const unknown = cells
      .map((cell, i) => (columns[i] === undefined && cell.length > 0 ? `${names[i] ?? ''}: ${cell}` : ''))
      .filter((cell) => cell.length > 0);
    return {
      raw,
      ...name,
      ageText: get('age'),
      sex: parseSex(get('sex'), letters) ?? '',
      hometown: get('hometown'),
      note: [get('note'), ...unknown].filter((n) => n.length > 0).join(', '),
    };
  });
}

/** Words that name how someone is addressed, not who they are: they go to the note. */
const HONORIFICS = new Set([
  'don',
  'doña',
  'dona',
  'sr.',
  'sr',
  'sra.',
  'sra',
  'srta.',
  'srta',
  'señor',
  'señora',
  'niño',
  'niña',
  'bebé',
  'bebe',
]);

/**
 * The same split for every reader (ADR 0021): a model that leaves the surname empty ("Jimena Vaes
 * Kiroz" all in given names) gets the rules' split, and "Doña", "Niño"… move to the note. Code
 * decides the shape of a name; a model only reads it (ADR 0003).
 */
export function completeSplit(row: DraftRow): DraftRow {
  let given = row.givenNames.trim();
  let note = row.note;
  const words = given.split(/\s+/);
  const first = words[0]?.toLowerCase() ?? '';
  if (words.length > 1 && HONORIFICS.has(first)) {
    given = words.slice(1).join(' ');
    note = [words[0], note].filter((part) => part !== undefined && part.length > 0).join(' · ');
  }
  if (row.firstSurname.trim().length > 0 || given.split(/\s+/).length < 2) {
    return given === row.givenNames && note === row.note ? row : { ...row, givenNames: given, note };
  }
  return { ...row, ...splitFullName(given), note };
}
