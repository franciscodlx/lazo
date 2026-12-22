/**
 * Finding places and reading what they need (ADR 0013). The portal does not keep its own list:
 * it reads the Lazo desk's public directory, then contacts only the places its operator approved.
 * Anything unreachable is reported, never hidden: a slow shelter must not blank the board.
 * Pure but for the injected fetch.
 */
import type { PlaceNeeds } from './needs.ts';

export interface ApprovedPlace {
  readonly origin: string;
  readonly network: string;
  readonly name: string;
}

/** Built into the site as portal.json (public: the same origins are in the manifest). */
export interface PortalSettings {
  readonly name: string;
  readonly desk: { readonly origin: string; readonly network: string };
  readonly places: readonly ApprovedPlace[];
}

export interface ListedPlace {
  readonly id: string;
  readonly name: string;
  readonly kind: PlaceNeeds['kind'];
  readonly locality: string;
  readonly origin: string;
  readonly network: string;
}

export interface Discovery {
  /** Where the list came from: the desk's live directory, or this portal's own approved list. */
  readonly source: 'desk' | 'approved';
  /** Places to contact: listed by the desk AND approved here (or only approved, if the desk is down). */
  readonly places: readonly ListedPlace[];
  /** Listed by the desk but not approved by this portal yet: shown, never contacted. */
  readonly notApproved: readonly { readonly name: string; readonly origin: string }[];
}

type Fetcher = typeof fetch;

const KINDS = new Set(['shelter', 'hospital', 'field_post']);

async function getJson(fetcher: Fetcher, url: string, timeoutMs: number): Promise<unknown> {
  const response = await fetcher(url, {
    credentials: 'omit',
    signal: AbortSignal.timeout(timeoutMs),
  });
  if (!response.ok) throw new Error(`${url} answered ${response.status}`);
  return response.json();
}

const text = (value: unknown, max = 200): value is string =>
  typeof value === 'string' && value.length > 0 && value.length <= max;
const texts = (value: unknown): value is string[] =>
  Array.isArray(value) && value.length <= 40 && value.every((item) => text(item));

function readListed(entry: unknown): ListedPlace | undefined {
  if (typeof entry !== 'object' || entry === null) return undefined;
  const p = entry as Record<string, unknown>;
  if (!text(p['id'], 80) || !text(p['name'], 80) || !text(p['locality']) || !text(p['network'], 41))
    return undefined;
  if (typeof p['kind'] !== 'string' || !KINDS.has(p['kind']) || !text(p['origin'])) return undefined;
  return {
    id: p['id'],
    name: p['name'],
    kind: p['kind'] as ListedPlace['kind'],
    locality: p['locality'],
    origin: new URL(p['origin']).origin,
    network: p['network'],
  };
}

/** Reads the desk's directory and keeps the approved places; falls back to the approved list. */
export async function discoverPlaces(
  settings: PortalSettings,
  fetcher: Fetcher = fetch,
  timeoutMs = 8000,
): Promise<Discovery> {
  const approved = new Map(settings.places.map((p) => [new URL(p.origin).origin, p]));
  try {
    const directory = await getJson(fetcher, `${settings.desk.origin}/directory.json`, timeoutMs);
    const entries = (directory as { places?: unknown }).places;
    if (!Array.isArray(entries)) throw new Error('directory.json has no places');
    const listed = entries.map(readListed).filter((p): p is ListedPlace => p !== undefined);
    return {
      source: 'desk',
      places: listed.filter((p) => approved.get(p.origin)?.network === p.network),
      notApproved: listed
        .filter((p) => approved.get(p.origin)?.network !== p.network)
        .map((p) => ({ name: p.name, origin: p.origin })),
    };
  } catch {
    return {
      source: 'approved',
      places: settings.places.map((p) => ({
        id: p.network,
        name: p.name,
        kind: 'shelter',
        locality: '',
        origin: new URL(p.origin).origin,
        network: p.network,
      })),
      notApproved: [],
    };
  }
}

export interface NeedsReport {
  readonly places: readonly PlaceNeeds[];
  readonly unreachable: readonly { readonly name: string; readonly origin: string }[];
}

/** Reads each place's public facts (/api/info) at once; slow or broken places are listed apart. */
export async function readNeeds(
  places: readonly ListedPlace[],
  fetcher: Fetcher = fetch,
  timeoutMs = 8000,
): Promise<NeedsReport> {
  const settled = await Promise.allSettled(
    places.map(async (place): Promise<PlaceNeeds> => {
      const info = (await getJson(fetcher, `${place.origin}/api/info`, timeoutMs)) as Record<string, unknown>;
      const needs = info['needs'];
      const doNotBring = info['doNotBring'];
      const updatedAt = info['updatedAt'];
      if (!texts(needs) || !texts(doNotBring) || !text(updatedAt, 40))
        throw new Error(`${place.origin}/api/info is not a Lazo place`);
      return {
        placeId: place.id,
        name: place.name,
        kind: place.kind,
        locality: text(info['locality']) ? info['locality'] : place.locality,
        page: `${place.origin}/`,
        needs,
        doNotBring,
        updatedAt,
      };
    }),
  );
  const ok: PlaceNeeds[] = [];
  const unreachable: { name: string; origin: string }[] = [];
  settled.forEach((result, i) => {
    const place = places[i];
    if (place === undefined) return;
    if (result.status === 'fulfilled') ok.push(result.value);
    else unreachable.push({ name: place.name, origin: place.origin });
  });
  return { places: ok, unreachable };
}
