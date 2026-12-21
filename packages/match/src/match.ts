import { comparePhrases, round, type Agreement, type TokenComparison } from './compare.ts';
import { nameTokens } from './normalize.ts';
import { ageBounds, mayBeMinor, type Age, type PersonDescriptor } from './person.ts';

/**
 * strong: the names agree and something else (age or hometown) backs them up.
 * possible: worth asking the person; never enough to tell a family "we found them".
 * none: do not suggest this person.
 */
export type MatchBand = 'strong' | 'possible' | 'none';

/** Why a result came out as it did. Codes, not prose, so any language can explain them. */
export type MatchReason =
  | 'given_exact'
  | 'given_nickname'
  | 'given_phonetic'
  | 'given_initial'
  | 'given_fuzzy'
  | 'given_mismatch'
  | 'surname_exact'
  | 'surname_phonetic'
  | 'surname_fuzzy'
  | 'surname_initial'
  | 'surname_mismatch'
  | 'surname_missing'
  | 'surnames_swapped'
  | 'second_surname_match'
  | 'second_surname_mismatch'
  | 'age_consistent'
  | 'age_uncertain'
  | 'age_conflict'
  | 'age_unknown'
  | 'sex_conflict'
  | 'hometown_match';

export interface MatchResult {
  /** 0–1, two decimals. Comparable only between results for the same query. */
  readonly score: number;
  readonly band: MatchBand;
  readonly reasons: readonly MatchReason[];
}

export const STRONG_THRESHOLD = 0.88;
export const POSSIBLE_THRESHOLD = 0.75;
/** A name part below this does not agree, whatever the rest says. */
const PART_AGREES = 0.75;
/** Score ceiling when the given name or the first surname disagrees. */
const DISAGREEMENT_CAP = 0.7;

/**
 * Compares what a family says about the person they look for with one person on a list.
 * Pure and deterministic: the same inputs always give the same result and reasons.
 */
export function matchPerson(query: PersonDescriptor, candidate: PersonDescriptor): MatchResult {
  const reasons: MatchReason[] = [];

  if (query.sex !== undefined && candidate.sex !== undefined && query.sex !== candidate.sex) {
    return { score: 0, band: 'none', reasons: ['sex_conflict'] };
  }
  const age = compareAges(query.age, candidate.age);
  if (age.reason === 'age_conflict') return { score: 0, band: 'none', reasons: ['age_conflict'] };

  const given = comparePhrases(nameTokens(query.givenNames), nameTokens(candidate.givenNames), 'given');
  reasons.push(givenReason(given));

  const surnames = compareSurnames(query, candidate);
  reasons.push(...surnames.reasons);

  let name: number;
  if (surnames.first === undefined) {
    name = given.score * 0.6;
  } else if (surnames.second === undefined) {
    name = 0.45 * given.score + 0.55 * surnames.first.score;
  } else {
    name = 0.4 * given.score + 0.4 * surnames.first.score + 0.2 * surnames.second.score;
  }
  if (given.score < PART_AGREES || (surnames.first !== undefined && surnames.first.score < PART_AGREES)) {
    name = Math.min(name, DISAGREEMENT_CAP);
  }
  if (surnames.swapped) name *= 0.95;

  reasons.push(age.reason);
  const hometown = sameHometown(query.hometown, candidate.hometown);
  if (hometown) reasons.push('hometown_match');

  const score = round(Math.min(1, name * age.factor + (hometown ? 0.03 : 0)));
  const corroborated = age.reason === 'age_consistent' || hometown;
  const certainName =
    given.how !== 'initial' && surnames.first !== undefined && surnames.first.how !== 'initial';

  let band: MatchBand = 'none';
  if (score >= STRONG_THRESHOLD && corroborated && certainName) band = 'strong';
  else if (score >= POSSIBLE_THRESHOLD) band = 'possible';
  return { score, band, reasons };
}

export interface Candidate<Id> {
  readonly id: Id;
  readonly person: PersonDescriptor;
}

export interface RankedCandidate<Id> extends Omit<MatchResult, 'band'> {
  readonly id: Id;
  readonly band: Exclude<MatchBand, 'none'>;
}

/** The best matches above "none", strongest first, at most `limit`. */
export function rankCandidates<Id>(
  query: PersonDescriptor,
  candidates: Iterable<Candidate<Id>>,
  limit = 3,
): RankedCandidate<Id>[] {
  const ranked: RankedCandidate<Id>[] = [];
  for (const candidate of candidates) {
    const { band, score, reasons } = matchPerson(query, candidate.person);
    if (band !== 'none') ranked.push({ id: candidate.id, band, score, reasons });
  }
  return ranked.sort((a, b) => b.score - a.score).slice(0, limit);
}

// ---------------------------------------------------------------------------------------------

function givenReason(given: TokenComparison): MatchReason {
  if (given.score < PART_AGREES) return 'given_mismatch';
  return `given_${agreementWord(given.how)}` as MatchReason;
}

function agreementWord(how: Agreement): 'exact' | 'nickname' | 'phonetic' | 'initial' | 'fuzzy' {
  return how === 'none' ? 'fuzzy' : how;
}

interface SurnameComparison {
  readonly first?: TokenComparison | undefined;
  readonly second?: TokenComparison | undefined;
  readonly swapped: boolean;
  readonly reasons: MatchReason[];
}

function compareSurnames(query: PersonDescriptor, candidate: PersonDescriptor): SurnameComparison {
  const q1 = nameTokens(query.firstSurname ?? '');
  const q2 = nameTokens(query.secondSurname ?? '');
  const c1 = nameTokens(candidate.firstSurname ?? '');
  const c2 = nameTokens(candidate.secondSurname ?? '');
  if (q1.length === 0 || (c1.length === 0 && c2.length === 0)) {
    return { swapped: false, reasons: ['surname_missing'] };
  }

  const straight = alignSurnames(q1, q2, c1, c2);
  const swapped = alignSurnames(q1, q2, c2, c1);
  const useSwapped = c2.length > 0 && swapped.total > straight.total + 0.15;
  const chosen = useSwapped ? swapped : straight;

  const reasons: MatchReason[] = [];
  if (useSwapped) reasons.push('surnames_swapped');
  if (chosen.first.score < PART_AGREES) reasons.push('surname_mismatch');
  else reasons.push(`surname_${surnameWord(chosen.first.how)}`);
  if (chosen.second !== undefined) {
    reasons.push(chosen.second.score >= PART_AGREES ? 'second_surname_match' : 'second_surname_mismatch');
  }
  return { first: chosen.first, second: chosen.second, swapped: useSwapped, reasons };
}

function surnameWord(how: Agreement): 'exact' | 'phonetic' | 'initial' | 'fuzzy' {
  return how === 'none' || how === 'nickname' ? 'fuzzy' : how;
}

function alignSurnames(
  q1: readonly string[],
  q2: readonly string[],
  c1: readonly string[],
  c2: readonly string[],
): { first: TokenComparison; second?: TokenComparison | undefined; total: number } {
  const first = comparePhrases(q1, c1, 'surname');
  const second = q2.length > 0 && c2.length > 0 ? comparePhrases(q2, c2, 'surname') : undefined;
  return { first, second, total: first.score + (second?.score ?? 0) };
}

function compareAges(
  query: Age | undefined,
  candidate: Age | undefined,
): { reason: 'age_consistent' | 'age_uncertain' | 'age_conflict' | 'age_unknown'; factor: number } {
  if (query === undefined || candidate === undefined) return { reason: 'age_unknown', factor: 1 };
  const q = ageBounds(query);
  const c = ageBounds(candidate);
  const gap = Math.max(0, q.min - c.max, c.min - q.max);
  // Children change fast: a 4-year-old is not a 9-year-old, while 64 and 69 are easily confused.
  const child = mayBeMinor(query) || mayBeMinor(candidate);
  const tolerance = child ? 1 : 2;
  const uncertain = child ? 2 : 6;
  if (gap <= tolerance) return { reason: 'age_consistent', factor: 1 };
  if (gap <= uncertain) return { reason: 'age_uncertain', factor: 0.9 };
  return { reason: 'age_conflict', factor: 0 };
}

function sameHometown(a: string | undefined, b: string | undefined): boolean {
  if (a === undefined || b === undefined) return false;
  return comparePhrases(nameTokens(a), nameTokens(b), 'surname').score >= 0.9;
}
