import { fromBase64Url, PersonQuerySchema, toBase64Url, type PersonQuery } from '@lazo/protocol';

/**
 * Hand-offs between a family desk and a shelter's page, with no server in between:
 * - the desk opens the shelter page with the search in the URL fragment (never sent to servers);
 * - after the family leaves a request there, the shelter page posts the code back to the desk
 *   window that opened it, and only to a desk origin it trusts.
 */
const FRAGMENT = '#lazo-search=';

export function searchFragment(query: PersonQuery): string {
  return FRAGMENT + toBase64Url(new TextEncoder().encode(JSON.stringify(query)));
}

export function readSearchFragment(hash: string): PersonQuery | undefined {
  if (!hash.startsWith(FRAGMENT)) return undefined;
  try {
    const json = new TextDecoder().decode(fromBase64Url(hash.slice(FRAGMENT.length)));
    const parsed = PersonQuerySchema.safeParse(JSON.parse(json));
    return parsed.success ? parsed.data : undefined;
  } catch {
    return undefined;
  }
}

export interface RequestLeftMessage {
  readonly type: 'lazo/request-left';
  readonly shelterId: string;
  readonly code: string;
}

export function isRequestLeftMessage(data: unknown): data is RequestLeftMessage {
  if (typeof data !== 'object' || data === null) return false;
  const message = data as Record<string, unknown>;
  return (
    message['type'] === 'lazo/request-left' &&
    typeof message['shelterId'] === 'string' &&
    typeof message['code'] === 'string' &&
    /^LZ-[0-9A-Z]{4}-[0-9A-Z]{4}$/.test(message['code'])
  );
}
