import { mayBeMinor, type PersonDescriptor } from '@lazo/match';
import { fail, ok, type Result } from './result.ts';

/**
 * Whether families may learn that this person is here. Asked at intake, changeable any time.
 *
 * - open: a matching search may be told "someone here may be the person you look for".
 * - ask_first: searches are never told; requests are relayed and the person decides.
 * - hidden: never matched, never relayed (for example, someone fleeing violence).
 */
export type Findability = 'open' | 'ask_first' | 'hidden';

export type Presence = 'present' | 'transferred' | 'left';

export interface Resident {
  readonly id: string;
  readonly person: PersonDescriptor;
  readonly findability: Findability;
  readonly presence: Presence;
  readonly registeredAt: Date;
  readonly updatedAt: Date;
  /** The device's id for this registration, so a re-sent offline queue registers it once. */
  readonly clientId?: string | undefined;
}

export type ResidentError = 'given_name_required' | 'name_too_long';

const MAX_NAME_PART = 60;

/**
 * Registers a person at intake. Only a given name is required: an unconscious patient may be
 * "Unknown woman" until someone knows more. A person who may be a minor is never `open`: children
 * are reunited through staff, never through a search result.
 */
export function registerResident(
  id: string,
  person: PersonDescriptor,
  findability: Findability,
  now: Date,
): Result<Resident, ResidentError> {
  const checked = checkPerson(person);
  if (!checked.ok) return checked;
  return ok({
    id,
    person: checked.value,
    findability: protectMinors(checked.value, findability),
    presence: 'present',
    registeredAt: now,
    updatedAt: now,
  });
}

export function correctResident(
  resident: Resident,
  person: PersonDescriptor,
  findability: Findability,
  now: Date,
): Result<Resident, ResidentError> {
  const checked = checkPerson(person);
  if (!checked.ok) return checked;
  return ok({
    ...resident,
    person: checked.value,
    findability: protectMinors(checked.value, findability),
    updatedAt: now,
  });
}

export function recordPresence(resident: Resident, presence: Presence, now: Date): Resident {
  return { ...resident, presence, updatedAt: now };
}

function protectMinors(person: PersonDescriptor, findability: Findability): Findability {
  return findability === 'open' && mayBeMinor(person.age) ? 'ask_first' : findability;
}

function checkPerson(person: PersonDescriptor): Result<PersonDescriptor, ResidentError> {
  const trimmed: PersonDescriptor = {
    givenNames: person.givenNames.trim(),
    firstSurname: blankToUndefined(person.firstSurname),
    secondSurname: blankToUndefined(person.secondSurname),
    age: person.age,
    sex: person.sex,
    hometown: blankToUndefined(person.hometown),
  };
  if (trimmed.givenNames.length === 0) return fail('given_name_required');
  const parts = [trimmed.givenNames, trimmed.firstSurname, trimmed.secondSurname, trimmed.hometown];
  if (parts.some((part) => part !== undefined && part.length > MAX_NAME_PART)) return fail('name_too_long');
  return ok(trimmed);
}

function blankToUndefined(text: string | undefined): string | undefined {
  const trimmed = text?.trim();
  return trimmed === undefined || trimmed.length === 0 ? undefined : trimmed;
}
