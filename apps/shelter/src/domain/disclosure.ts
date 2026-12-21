import { mayBeMinor } from '@lazo/match';
import type { Resident } from './resident.ts';

/**
 * What a matching search may learn about a resident. This is the heart of Lazo's privacy model,
 * following the Restoring Family Links principle that the sought person decides:
 *
 * - disclose: the answer may say "someone here may be the person" (with an opaque reference).
 * - relay: the answer must look exactly like "nobody here"; a request the family leaves is
 *   still matched by staff and the person is asked.
 * - never: not matched, not relayed.
 */
export type Disclosure = 'disclose' | 'relay' | 'never';

export function disclosureFor(resident: Resident): Disclosure {
  if (resident.findability === 'hidden') return 'never';
  if (resident.presence !== 'present') return 'relay';
  if (mayBeMinor(resident.person.age)) return 'relay';
  if (resident.findability === 'ask_first') return 'relay';
  return 'disclose';
}
