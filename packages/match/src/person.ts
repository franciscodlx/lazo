/**
 * How a person is described, both by a family that searches and by a shelter that registers.
 * Every field but the given names is optional: lists made in a disaster are incomplete.
 */
export interface PersonDescriptor {
  /** One or more given names: "María Guadalupe", "Lupe", "José Ángel". */
  readonly givenNames: string;
  /** Paternal (first) surname in Spanish naming; the only surname in most other cultures. */
  readonly firstSurname?: string | undefined;
  /** Maternal (second) surname in Spanish naming. */
  readonly secondSurname?: string | undefined;
  readonly age?: Age | undefined;
  readonly sex?: Sex | undefined;
  /** Town, neighbourhood or city the person comes from. */
  readonly hometown?: string | undefined;
}

export type Sex = 'female' | 'male';

/** An exact age, or a range when the age is estimated ("about 70", "a boy of 6 or 7"). */
export type Age = { readonly kind: 'exact'; readonly years: number } | AgeRange;

export interface AgeRange {
  readonly kind: 'range';
  readonly min: number;
  readonly max: number;
}

export const exactAge = (years: number): Age => ({ kind: 'exact', years });
export const ageRange = (min: number, max: number): Age => ({ kind: 'range', min, max });

/** "About 70" → 67–73: the spread people usually mean when they guess an age. */
export const aboutAge = (years: number): Age => ageRange(Math.max(0, years - 3), years + 3);

export function ageBounds(age: Age): { min: number; max: number } {
  return age.kind === 'exact' ? { min: age.years, max: age.years } : { min: age.min, max: age.max };
}

/** True when every age in the range is under 18. Unknown age is not a minor. */
export function isMinor(age: Age | undefined): boolean {
  return age !== undefined && ageBounds(age).max < 18;
}

/** True when any age in the range is under 18: a person who may be a minor is protected as one. */
export function mayBeMinor(age: Age | undefined): boolean {
  return age !== undefined && ageBounds(age).min < 18;
}
