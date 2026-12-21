export { foldText, nameTokens } from './normalize.ts';
export { phoneticKey } from './phonetic.ts';
export { jaroWinkler } from './similarity.ts';
export { areNicknameForms } from './nicknames.ts';
export { compareTokens, comparePhrases, type Agreement, type TokenComparison } from './compare.ts';
export {
  matchPerson,
  rankCandidates,
  STRONG_THRESHOLD,
  POSSIBLE_THRESHOLD,
  type MatchBand,
  type MatchReason,
  type MatchResult,
  type Candidate,
  type RankedCandidate,
} from './match.ts';
export {
  aboutAge,
  ageBounds,
  ageRange,
  exactAge,
  isMinor,
  mayBeMinor,
  type Age,
  type AgeRange,
  type PersonDescriptor,
  type Sex,
} from './person.ts';
export { assessQuery, type MissingPart } from './specificity.ts';
