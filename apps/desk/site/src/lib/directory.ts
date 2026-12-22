import type { RevokedKey } from '@lazo/protocol';
import type { PinnedPlace } from '@lazo/web-kit';

export interface Directory {
  readonly name: string;
  readonly pinnedAt: string;
  readonly places: readonly PinnedPlace[];
  /** Keys the directory revoked (ADR 0014); older directories have none. */
  readonly revoked?: readonly RevokedKey[];
}

/** The pinned directory this desk publishes at ./directory.json (see apps/desk/src/directory.ts). */
export async function loadDirectory(
  fetcher: typeof fetch = fetch,
  url: string | URL = 'directory.json',
): Promise<Directory> {
  const response = await fetcher(url, { credentials: 'omit' });
  if (!response.ok) throw new Error(`directory.json answered ${response.status}`);
  return (await response.json()) as Directory;
}

export function placeByOrigin(directory: Directory, origin: string): PinnedPlace | undefined {
  return directory.places.find((place) => place.origin === origin);
}

export function placeById(directory: Directory, id: string): PinnedPlace | undefined {
  return directory.places.find((place) => place.id === id);
}

/** The partner tool name the model sees for a place: the last segment of its network URL. */
export function partnerTool(place: PinnedPlace): string {
  return place.network;
}
