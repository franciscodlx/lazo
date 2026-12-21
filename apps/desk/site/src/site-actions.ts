/**
 * The family desk's operations as agent tools (agent-manifest.json → actions). Each wraps a
 * method of `App.desk`, which the page's own buttons use too.
 */
import { describeSought, PERSON_SCHEMA, toQuery, type PersonArgs } from '@lazo/web-kit';
import { App } from './lib/desk.ts';
import { partnerTool } from './lib/directory.ts';

interface ActionContext {
  readonly slyData?: Record<string, unknown>;
}

interface Registry {
  register(definition: object): void;
}

const NO_ARGS = { type: 'object', properties: {}, additionalProperties: false } as const;

export function registerActions(actions: Registry): void {
  actions.register({
    name: 'list_places',
    description:
      'List the shelters, hospitals and field posts this desk can ask: name, kind, area, and the partner tool that reaches each one. Changes nothing.',
    effect: 'read',
    inputSchema: NO_ARGS,
    execute: async () => {
      const { places } = await App.desk.directory();
      return {
        ok: true,
        places: places.map((p) => ({
          name: p.name,
          kind: p.kind,
          locality: p.locality,
          partnerTool: partnerTool(p),
          page: `${p.origin}/`,
        })),
      };
    },
  });

  actions.register({
    name: 'search_places',
    description:
      'Ask every place at once whether the person the visitor is looking for may be there. Needs a full given name and a full surname; add age, sex and hometown when known. The browser first shows the visitor which places will be asked and exactly what is sent, and they choose. Each answer is checked against the place\'s signature by code. Returns one result per place: "possible_match" with candidates (band and "why", computed by the place: repeat them, never change them), "no_confirmed_match", "refused" (too vague), "untrusted" (failed the signature check: tell the visitor to ignore it) or "unreachable". Never say the person is somewhere: staff ask the person first.',
    effect: 'read',
    inputSchema: PERSON_SCHEMA,
    execute: async (args: PersonArgs) => {
      const query = toQuery(args);
      if ('ok' in query) return query;
      const search = await App.desk.search(query);
      if ('ok' in search) return search;
      return {
        ok: true,
        lookingFor: describeSought(query),
        summary: search.summary,
        places: search.results.map(({ place, outcome }) => ({
          place: place.name,
          partnerTool: partnerTool(place),
          status: outcome.kind === 'answered' ? outcome.result.status : outcome.kind,
          candidates: outcome.kind === 'answered' ? outcome.candidates : undefined,
          signatureChecked: outcome.kind === 'answered',
        })),
      };
    },
  });

  actions.register({
    name: 'remember_request',
    description:
      "Call it right after a place's partner tool reports that a request was kept. It saves that request's private tracing code in this browser's list, so the visitor can follow it here. The code is private: you never see it, never ask for it. Pass who the request is for, in a few words.",
    effect: 'write',
    inputSchema: {
      type: 'object',
      additionalProperties: false,
      required: ['lookingFor'],
      properties: {
        lookingFor: {
          type: 'string',
          maxLength: 120,
          description: 'Who the request is for, e.g. "María Guadalupe Hernández López, 67".',
        },
      },
    },
    slyData: { reads: ['tracing_code', 'tracing_shelter'] },
    execute: async (args: { lookingFor: string }, context?: ActionContext) => {
      const code = context?.slyData?.['tracing_code'];
      const shelter = context?.slyData?.['tracing_shelter'];
      if (typeof code !== 'string' || typeof shelter !== 'string') {
        return {
          ok: false,
          reason: 'No new request code came back from a place in this chat. Nothing was saved.',
        };
      }
      const saved = await App.desk.remember(shelter, code, args.lookingFor);
      return saved
        ? { ok: true, note: 'Saved in this browser. The visitor can follow it under "My requests".' }
        : { ok: true, note: "It was already in the visitor's list." };
    },
  });

  actions.register({
    name: 'my_requests',
    description:
      'Check every request saved in this browser at the place that holds it (only the code is sent). Returns, per request, whom it is for, the place and its state: "waiting", "reply" (the person answered: their words are shown to the visitor on the page, never repeat or guess them), "safe" (safe, chose not to share where) or "closed". Changes nothing.',
    effect: 'read',
    inputSchema: NO_ARGS,
    execute: async () => {
      const views = await App.desk.refreshStatuses();
      return {
        ok: true,
        requests: views.map((v) => ({
          for: v.request.sought,
          place: v.place?.name ?? v.request.shelterId,
          state: v.status?.kind === 'status' ? v.status.state : (v.status?.kind ?? 'unknown'),
        })),
      };
    },
  });
}
