/**
 * Registers a shelter's fictional demo people through the staff API, so it works the same on a
 * local server and on a deployed one. Skips people already registered (same names and age).
 *
 *   STAFF_PASSCODE=… pnpm --filter @lazo/shelter seed --shelter albergue-norte --url http://localhost:7331
 */
import { readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';

const args = process.argv.slice(2);
const option = (name: string, fallback: string) => {
  const index = args.indexOf(`--${name}`);
  return index >= 0 ? (args[index + 1] ?? fallback) : fallback;
};
const shelter = option('shelter', 'albergue-norte');
const base = option('url', 'http://localhost:7331').replace(/\/$/, '');
const passcode = process.env['STAFF_PASSCODE'];
if (passcode === undefined) throw new Error('Set STAFF_PASSCODE');

const people = JSON.parse(
  readFileSync(
    join(
      resolve(process.env['SEED_DIR'] ?? join(import.meta.dirname, '../shelters/seed')),
      `${shelter}.json`,
    ),
    'utf8',
  ),
) as Record<string, unknown>[];

const signIn = await fetch(`${base}/api/staff/session`, {
  method: 'POST',
  headers: { 'Content-Type': 'application/json' },
  body: JSON.stringify({ passcode }),
});
if (!signIn.ok) throw new Error(`Sign-in failed: ${signIn.status}`);
const cookie = (signIn.headers.get('set-cookie') ?? '').split(';')[0] ?? '';
const headers = { 'Content-Type': 'application/json', Cookie: cookie };

const existing = (await (await fetch(`${base}/api/staff/residents`, { headers })).json()) as {
  person: unknown;
}[];
const key = (p: unknown) => JSON.stringify(p);
const known = new Set(existing.map((r) => key(r.person)));

let added = 0;
for (const { findability, ...person } of people) {
  if (known.has(key(person))) continue;
  const res = await fetch(`${base}/api/staff/residents`, {
    method: 'POST',
    headers,
    body: JSON.stringify({ ...person, findability }),
  });
  if (!res.ok) throw new Error(`Could not register ${String(person['givenNames'])}: ${res.status}`);
  added++;
}
console.log(`${shelter}: ${added} added, ${people.length - added} already there.`);
