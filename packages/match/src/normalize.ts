/**
 * Text folding for names as people really write them: on paper lists, in a hurry, on a phone
 * keyboard without accents. Everything that matching compares goes through here first.
 */

/** Words that join surnames or mark them ("de la Cruz", "Pérez y Gómez", "van der Berg"). */
const PARTICLES = new Set([
  'de',
  'del',
  'la',
  'las',
  'los',
  'y',
  'e',
  'da',
  'das',
  'do',
  'dos',
  'di',
  'van',
  'von',
  'der',
  'den',
]);

/** Abbreviations that stand for a whole given name on Spanish-language records. */
const ABBREVIATIONS: ReadonlyMap<string, string> = new Map([
  ['ma', 'maria'],
  ['fco', 'francisco'],
  ['gpe', 'guadalupe'],
  ['jma', 'jose maria'],
]);

/**
 * Lower-cases, removes accents and diaeresis (also folds ñ to n, as many registers do), turns
 * punctuation into spaces and collapses whitespace.
 */
export function foldText(text: string): string {
  return text
    .normalize('NFD')
    .replace(/\p{M}+/gu, '')
    .toLowerCase()
    .replace(/[^a-z0-9\s]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

/**
 * Splits a name into comparable tokens: folded, particles dropped, common abbreviations
 * expanded ("Ma." → "maria", "Gpe." → "guadalupe"). Single letters are kept: they are initials.
 */
export function nameTokens(text: string): string[] {
  return foldText(text)
    .split(' ')
    .filter((token) => token.length > 0 && !PARTICLES.has(token))
    .flatMap((token) => (ABBREVIATIONS.get(token) ?? token).split(' '));
}

/** True when the token is a single letter, as in "J. Pérez". */
export function isInitial(token: string): boolean {
  return token.length === 1;
}
