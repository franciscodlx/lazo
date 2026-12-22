import { describe, expect, it, vi } from 'vitest';
import { discoverPlaces, readNeeds, type PortalSettings } from '../site/src/lib/places.ts';

const settings: PortalSettings = {
  name: 'Ayuda',
  desk: { origin: 'https://desk.example', network: 'lazo_desk' },
  places: [
    { origin: 'https://norte.example', network: 'albergue_norte', name: 'Norte' },
    { origin: 'https://sur.example', network: 'hospital_sur', name: 'Sur' },
  ],
};

const listed = (id: string, origin: string, network: string) => ({
  id,
  name: id,
  kind: 'shelter',
  locality: 'CDMX',
  origin,
  network,
  keyId: 'k',
  publicKey: 'x',
});

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });

function fetcherFor(routes: Record<string, () => Response | Promise<Response>>): typeof fetch {
  return vi.fn((input: RequestInfo | URL) => {
    const url = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url;
    const route = routes[url];
    return route === undefined ? Promise.reject(new TypeError('offline')) : Promise.resolve(route());
  });
}

describe('discoverPlaces', () => {
  it('contacts only places the desk lists and this portal approved; shows the rest apart', async () => {
    const fetcher = fetcherFor({
      'https://desk.example/directory.json': () =>
        json({
          places: [
            listed('norte', 'https://norte.example', 'albergue_norte'),
            listed('nuevo', 'https://nuevo.example', 'nuevo_albergue'),
            { id: 'broken' },
          ],
        }),
    });
    const found = await discoverPlaces(settings, fetcher);
    expect(found.source).toBe('desk');
    expect(found.places.map((p) => p.id)).toEqual(['norte']);
    expect(found.notApproved).toEqual([{ name: 'nuevo', origin: 'https://nuevo.example' }]);
  });

  it('does not contact a listed origin under a different network name', async () => {
    const fetcher = fetcherFor({
      'https://desk.example/directory.json': () =>
        json({ places: [listed('norte', 'https://norte.example', 'other_network')] }),
    });
    const found = await discoverPlaces(settings, fetcher);
    expect(found.places).toEqual([]);
    expect(found.notApproved).toHaveLength(1);
  });

  it('falls back to its own approved list when the desk cannot be reached', async () => {
    const found = await discoverPlaces(settings, fetcherFor({}));
    expect(found.source).toBe('approved');
    expect(found.places.map((p) => p.origin)).toEqual(['https://norte.example', 'https://sur.example']);
  });

  it('falls back when the directory is not a directory', async () => {
    const fetcher = fetcherFor({ 'https://desk.example/directory.json': () => json({ hello: 1 }) });
    expect((await discoverPlaces(settings, fetcher)).source).toBe('approved');
  });
});

describe('readNeeds', () => {
  const places = [
    {
      id: 'norte',
      name: 'Norte',
      kind: 'shelter' as const,
      locality: 'GAM',
      origin: 'https://norte.example',
      network: 'n',
    },
    {
      id: 'sur',
      name: 'Sur',
      kind: 'hospital' as const,
      locality: 'Tlalpan',
      origin: 'https://sur.example',
      network: 's',
    },
    {
      id: 'raro',
      name: 'Raro',
      kind: 'shelter' as const,
      locality: 'X',
      origin: 'https://raro.example',
      network: 'r',
    },
  ];

  it('reads every place at once and lists the unreachable or invalid ones apart', async () => {
    const fetcher = fetcherFor({
      'https://norte.example/api/info': () =>
        json({ needs: ['Bottled water'], doNotBring: ['Used clothing'], updatedAt: '2026-12-21T10:00:00Z' }),
      'https://sur.example/api/info': () => json({}, 503),
      'https://raro.example/api/info': () => json({ needs: 'water', doNotBring: [], updatedAt: 'x' }),
    });
    const report = await readNeeds(places, fetcher);
    expect(report.places).toEqual([
      {
        placeId: 'norte',
        name: 'Norte',
        kind: 'shelter',
        locality: 'GAM',
        page: 'https://norte.example/',
        needs: ['Bottled water'],
        doNotBring: ['Used clothing'],
        updatedAt: '2026-12-21T10:00:00Z',
      },
    ]);
    expect(report.unreachable.map((p) => p.name)).toEqual(['Sur', 'Raro']);
  });

  it('gives up on a slow place after the timeout', async () => {
    const slow: typeof fetch = (_input, init) =>
      new Promise((_resolve, reject) => {
        init?.signal?.addEventListener('abort', () => {
          reject(new DOMException('timeout', 'TimeoutError'));
        });
      });
    const report = await readNeeds(places.slice(0, 1), slow, 20);
    expect(report.unreachable).toHaveLength(1);
  });
});

describe('Portal', async () => {
  const { Portal } = await import('../site/src/lib/portal.ts');
  const settingsBody = {
    name: 'Ayuda',
    desk: { origin: 'https://desk.example', network: 'lazo_desk' },
    places: [{ origin: 'https://norte.example', network: 'albergue_norte', name: 'Norte' }],
  };
  const routes = (updatedAt: string) =>
    fetcherFor({
      'portal.json': () => json(settingsBody),
      'https://desk.example/directory.json': () =>
        json({ places: [listed('norte', 'https://norte.example', 'albergue_norte')] }),
      'https://norte.example/api/info': () =>
        json({ needs: ['Agua embotellada'], doNotBring: ['Ropa usada'], updatedAt }),
    });

  it('builds the board once a minute and advises from it', async () => {
    let now = new Date('2026-12-22T12:00:00Z');
    const fetcher = routes('2026-12-20T12:00:00Z');
    const portal = new Portal('portal.json', fetcher, () => now);
    const board = await portal.load();
    expect(board.rows.map((r) => r.key)).toEqual(['water']);
    expect(board.stale).toEqual(['norte']);
    await portal.load();
    expect(fetcher).toHaveBeenCalledTimes(3);
    const { advice } = await portal.advise('ropa');
    expect(advice.refused.map((p) => p.asked)).toEqual(['Ropa usada']);
    now = new Date('2026-12-22T12:02:00Z');
    await portal.load();
    expect(fetcher).toHaveBeenCalledTimes(6);
  });

  it('forgets a failed read so the next call tries again', async () => {
    const portal = new Portal('portal.json', fetcherFor({}));
    await expect(portal.load()).rejects.toThrow();
    await expect(portal.load(true)).rejects.toThrow();
  });
});
