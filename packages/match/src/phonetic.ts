/**
 * A phonetic key for Spanish-language names (with English loan spellings), so that the spellings
 * a volunteer hears and writes down land on the same key: "Hernández" and "Ernandes", "Ximena" and
 * "Jimena", "Yolanda" and "Llolanda", "Báez" and "Vaes", "Quiroz" and "Kiros".
 *
 * Input must already be folded (see `foldText`): lower case, no accents.
 */
export function phoneticKey(token: string): string {
  let key = token;
  const rules: readonly (readonly [RegExp, string])[] = [
    [/ph/g, 'f'],
    [/th/g, 't'],
    [/sh/g, 'S'], // keep "sh" apart from "s" before the silent-h rule
    [/ch/g, 'C'], // keep "ch" apart from the silent h
    [/h/g, ''], // h is silent in Spanish
    [/ll/g, 'y'],
    [/qu/g, 'k'],
    [/g([ei])/g, 'j$1'], // Gerardo, Giménez sound like j…
    [/gu([ei])/g, 'g$1'], // …but Guillermo, Miguel keep a hard g
    [/sc([ei])/g, 's$1'],
    [/c([ei])/g, 's$1'],
    [/z/g, 's'],
    [/c/g, 'k'],
    [/^x/, 'j'], // Ximena, Xavier
    [/x/g, 'ks'],
    [/v/g, 'b'],
    [/w/g, 'u'],
    [/y(?![aeiou])/g, 'i'], // Eloy, Ybarra: y as a vowel
    [/(.)\1+/g, '$1'], // rr, ll leftovers, double letters
  ];
  for (const [pattern, replacement] of rules) key = key.replace(pattern, replacement);
  return key;
}
