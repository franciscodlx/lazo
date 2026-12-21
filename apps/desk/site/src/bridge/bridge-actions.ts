/**
 * What the family desk shares with other agentic sites: the list of places it can ask, with
 * their partner tools. Searching stays on the desk's own page, where the visitor chooses the
 * places on a consent card; a newspaper or city portal can call each place's network directly.
 */
import { loadDirectory, partnerTool } from '../lib/directory.ts';

interface Registry {
  register(definition: object): void;
}

export function registerActions(actions: Registry): void {
  actions.register({
    name: 'list_places',
    description:
      'List the shelters, hospitals and field posts this desk can ask: name, kind, area, and the network URL that reaches each one. Changes nothing.',
    effect: 'read',
    availability: 'bridge',
    callerOrigins: ['*'],
    inputSchema: { type: 'object', properties: {}, additionalProperties: false },
    execute: async () => {
      // The bridge page lives in bridge/; the directory sits at the site root.
      const { places } = await loadDirectory(fetch, new URL('../directory.json', location.href));
      return {
        ok: true,
        places: places.map((p) => ({
          name: p.name,
          kind: p.kind,
          locality: p.locality,
          partnerTool: partnerTool(p),
          network: `${p.origin}/${p.network}`,
        })),
      };
    },
  });
}
