import { canonicalJson, sha256Base64Url } from './signing.ts';
import type { PersonQuery } from './messages.ts';

/**
 * Tracing codes are read aloud over bad phone lines and copied by hand, so they use Crockford's
 * base32 alphabet (no I, L, O or U) in three groups: "LZ-7K4Q-9MXT".
 */
export const CODE_ALPHABET = '0123456789ABCDEFGHJKMNPQRSTVWXYZ';
export const TRACING_CODE_PATTERN = /^LZ-[0-9A-HJKMNP-TV-Z]{4}-[0-9A-HJKMNP-TV-Z]{4}$/;

/** Upper-cases, strips spaces and maps the letters people confuse (O→0, I/L→1) before checking. */
export function normalizeTracingCode(input: string): string | undefined {
  const compact = input.toUpperCase().replace(/[\s-]/g, '');
  const body = (compact.startsWith('LZ') ? compact.slice(2) : compact)
    .replace(/O/g, '0')
    .replace(/[IL]/g, '1');
  if (body.length !== 8) return undefined;
  const code = `LZ-${body.slice(0, 4)}-${body.slice(4)}`;
  return TRACING_CODE_PATTERN.test(code) ? code : undefined;
}

/** Makes a code from 8 random values in [0, 255]; the caller supplies the randomness. */
export function tracingCodeFrom(randomBytes: Uint8Array): string {
  if (randomBytes.length < 8) throw new RangeError('tracingCodeFrom: needs 8 random bytes');
  let body = '';
  for (let i = 0; i < 8; i++) body += CODE_ALPHABET.charAt((randomBytes[i] ?? 0) % 32);
  return `LZ-${body.slice(0, 4)}-${body.slice(4)}`;
}

/** The digest a shelter echoes in its answer, so a family can tell which question it answers. */
export function digestQuery(query: PersonQuery): Promise<string> {
  return sha256Base64Url(canonicalJson(query));
}
