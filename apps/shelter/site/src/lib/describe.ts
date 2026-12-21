import type { MatchReason } from '@lazo/match';
import type { CheckResult, TracingState } from '@lazo/protocol';

/**
 * Plain words for the matcher's reason codes (ADR 0003). The page and the agent both use these:
 * the model may rephrase them, never invent new ones.
 */
const REASONS: Record<MatchReason, string> = {
  given_exact: 'the given name is the same',
  given_nickname: 'the given name matches a common nickname',
  given_phonetic: 'the given name sounds the same, spelled differently',
  given_initial: 'only an initial was written for the given name',
  given_fuzzy: 'the given name is spelled almost the same',
  given_mismatch: 'the given name is different',
  surname_exact: 'the surname is the same',
  surname_phonetic: 'the surname sounds the same, spelled differently',
  surname_fuzzy: 'the surname is spelled almost the same',
  surname_initial: 'only an initial was written for the surname',
  surname_mismatch: 'the surname is different',
  surname_missing: 'no surname was written down',
  surnames_swapped: 'the two surnames were written in the other order',
  second_surname_match: 'the second surname matches too',
  second_surname_mismatch: 'the second surname is different',
  age_consistent: 'the age fits',
  age_uncertain: 'the age is a few years off',
  age_conflict: 'the age does not fit',
  age_unknown: 'the age is not known on one side',
  sex_conflict: 'the sex recorded is different',
  hometown_match: 'the hometown is the same',
};

export function explainReasons(reasons: readonly MatchReason[]): string {
  const words = reasons.map((reason) => REASONS[reason]);
  if (words.length <= 1) return words.join('');
  return `${words.slice(0, -1).join(', ')} and ${words.at(-1) ?? ''}`;
}

export function explainResult(result: CheckResult, shelterName: string): string {
  switch (result.status) {
    case 'possible_match':
      return result.candidates.some((c) => c.band === 'strong')
        ? `Someone at ${shelterName} may be the person you are looking for. Staff will ask them before anything is shared.`
        : `Someone at ${shelterName} could be the person you are looking for, but the details do not fully agree. Staff can ask them.`;
    case 'no_confirmed_match':
      return `${shelterName} cannot confirm anyone with these details. You can still leave a request: if the person is here and wants to be asked first, or arrives later, staff will ask them.`;
    case 'refused':
      return 'Please give at least one full given name and one full surname, not initials. This keeps anyone from browsing who is here.';
  }
}

export function explainState(state: TracingState): string {
  switch (state) {
    case 'waiting':
      return 'Your request is open. Staff will look for the person and ask them. Check again later.';
    case 'reply':
      return 'The person was asked and chose to answer you.';
    case 'safe':
      return 'The person received your message and wants you to know they are safe. They chose not to share where they are.';
    case 'closed':
      return 'This request is closed. The shelter could not put you in touch through it.';
  }
}
