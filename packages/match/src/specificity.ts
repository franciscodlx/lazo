import { isInitial, nameTokens } from './normalize.ts';
import type { PersonDescriptor } from './person.ts';

export type MissingPart = 'given_name' | 'surname';

/**
 * A search must name one person, not sweep a list: a full given name and a full surname, not
 * initials. Shelters refuse anything less, so nobody can list who is inside by asking for "A*".
 */
export function assessQuery(query: PersonDescriptor): { ok: boolean; missing: MissingPart[] } {
  const missing: MissingPart[] = [];
  if (!hasFullWord(query.givenNames)) missing.push('given_name');
  if (!hasFullWord(query.firstSurname ?? '') && !hasFullWord(query.secondSurname ?? ''))
    missing.push('surname');
  return { ok: missing.length === 0, missing };
}

function hasFullWord(text: string): boolean {
  return nameTokens(text).some((token) => !isInitial(token));
}
