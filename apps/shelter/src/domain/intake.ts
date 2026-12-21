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

/**
 * The sex written on a line. A lone "M" is ambiguous (male in English, "mujer" in Spanish), so it
 * stays unknown and staff fill it in; a wrong sex would block a real match (ADR 0003).
 */
export function parseSex(text: string): Sex | undefined {
  const folded = text
    .normalize('NFD')
    .replace(/\p{M}+/gu, '')
    .trim()
    .toLowerCase()
    .replace(/\.$/, '');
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

  if (parts.length <= 1) return { givenNames: parts[0] ?? '', firstSurname: '', secondSurname: '' };
  if (parts.length === 2)
    return { givenNames: parts[0] ?? '', firstSurname: parts[1] ?? '', secondSurname: '' };
  return {
    givenNames: parts.slice(0, -2).join(' '),
    firstSurname: parts.at(-2) ?? '',
    secondSurname: parts.at(-1) ?? '',
  };
}

/**
 * A typed or pasted list, read by rules with no model: one person per line, the name first, then
 * any of age, sex and hometown separated by commas, semicolons, tabs or " - ".
 *   "Lupe Hernandes, ~68, F, San Juan de Aragón"
 */
export function rowsFromText(text: string): DraftRow[] {
  return text
    .split(/\r?\n/)
    .map((line) => line.replace(/^\s*(?:\d+[.)]|[-*•])\s*/, '').trim())
    .filter((line) => line.length > 0)
    .slice(0, INTAKE_LIMITS.rows)
    .map((raw) => {
      const [name = '', ...rest] = raw.split(/\s*[,;\t]\s*|\s+-\s+/);
      const row = { raw, ...splitFullName(name), ageText: '', sex: '', hometown: '', note: '' };
      const notes: string[] = [];
      for (const part of rest.filter((p) => p.length > 0)) {
        if (row.ageText === '' && parseAgeText(part) !== undefined) row.ageText = part;
        else if (row.sex === '' && parseSex(part) !== undefined) row.sex = part;
        else if (row.hometown === '') row.hometown = part;
        else notes.push(part);
      }
      return { ...row, note: notes.join(', ') };
    });
}
