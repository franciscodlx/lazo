import { fail, ok, type Result } from './result.ts';

/**
 * What a shelter tells everyone: where it is, when to come, what it needs and what not to bring.
 * Families, donors and other agentic sites read it; staff keep it current.
 */
export interface PublicFacts {
  readonly address: string;
  readonly hours: string;
  readonly services: readonly string[];
  readonly needs: readonly string[];
  readonly doNotBring: readonly string[];
  readonly updatedAt: Date;
}

export type FactsError = 'address_required' | 'text_too_long' | 'too_many_items';

export const FACT_LIMITS = { text: 160, item: 60, items: 12 } as const;

export interface FactsInput {
  readonly address: string;
  readonly hours: string;
  readonly services: readonly string[];
  readonly needs: readonly string[];
  readonly doNotBring: readonly string[];
}

export function definePublicFacts(input: FactsInput, now: Date): Result<PublicFacts, FactsError> {
  const address = input.address.trim();
  const hours = input.hours.trim();
  if (address.length === 0) return fail('address_required');
  if (address.length > FACT_LIMITS.text || hours.length > FACT_LIMITS.text) return fail('text_too_long');

  const lists = [input.services, input.needs, input.doNotBring].map(cleanList);
  if (lists.some((list) => list.length > FACT_LIMITS.items)) return fail('too_many_items');
  if (lists.some((list) => list.some((item) => item.length > FACT_LIMITS.item))) return fail('text_too_long');
  const [services = [], needs = [], doNotBring = []] = lists;
  return ok({ address, hours, services, needs, doNotBring, updatedAt: now });
}

function cleanList(items: readonly string[]): string[] {
  return [...new Set(items.map((item) => item.trim()).filter((item) => item.length > 0))];
}
