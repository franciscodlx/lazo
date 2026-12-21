/**
 * Registers this shelter's operations with the agent runtime (agent-manifest.json → actions).
 * Each action wraps a method of `App.page`, which the page's own forms use too.
 */
import {
  CHECK_PERSON_DESCRIPTION,
  PERSON_SCHEMA,
  SHELTER_INFO_DESCRIPTION,
  checkPerson,
  getShelterInfo,
} from './lib/actions.ts';
import { App, toQuery, type PersonArgs } from './lib/shelter-page.ts';
import { PendingContact } from './lib/pending-contact.ts';

interface ActionContext {
  readonly slyData?: Record<string, unknown>;
}

interface Registry {
  register(definition: object): void;
}

export function registerActions(actions: Registry): void {
  actions.register({
    name: 'get_shelter_info',
    description: SHELTER_INFO_DESCRIPTION,
    effect: 'read',
    inputSchema: { type: 'object', properties: {}, additionalProperties: false },
    execute: getShelterInfo,
  });

  actions.register({
    name: 'check_person',
    description: CHECK_PERSON_DESCRIPTION,
    effect: 'read',
    inputSchema: PERSON_SCHEMA,
    execute: checkPerson,
  });

  actions.register({
    name: 'leave_request',
    description:
      "Call it only when the visitor asks to leave a request for the person they are looking for, after website_check_person. Pass the same person details. The browser opens this place's own form, where the visitor checks the request and types how to reach them, so never ask for their phone, email or address. The tracing code is private: the visitor sees it in the form and in a private note, so never ask for it or make one up. Returns ok true when the request is kept, or ok false with a reason.",
    effect: 'irreversible',
    inputSchema: {
      ...PERSON_SCHEMA,
      properties: {
        ...PERSON_SCHEMA.properties,
        ref: {
          type: 'string',
          maxLength: 64,
          description: 'The candidate ref from website_check_person, if there was a possible match.',
        },
      },
    },
    slyData: { writes: ['tracing_code'] },
    execute: async (args: PersonArgs & { ref?: string }) => {
      const query = toQuery(args);
      if ('ok' in query) return query;
      const seeker = PendingContact.take();
      if (seeker === undefined) {
        return { ok: false, reason: 'The visitor did not fill in the request form. Nothing was sent.' };
      }
      const left = await App.page.leaveRequest(query, args.ref ?? App.page.refFor(query), seeker);
      if ('ok' in left) return left;
      return {
        ok: true,
        state: left.status.payload.state,
        note: 'The request is kept. Staff will look for the person and ask them; the person decides whether to answer. The visitor has the tracing code privately and can check it on this page.',
        sly_data: { tracing_code: left.code },
      };
    },
  });

  actions.register({
    name: 'request_status',
    description:
      'Check the request the visitor left in this chat. Uses the private tracing code, so never ask for it. Returns state: "waiting", "reply" (the person answered; their words are shown to the visitor privately, never repeat or guess them), "safe" (the person is safe but did not share where they are) or "closed". For a code from another day, the visitor uses "Check a request" on the page.',
    effect: 'read',
    inputSchema: { type: 'object', properties: {}, additionalProperties: false },
    slyData: { reads: ['tracing_code'], writes: ['tracing_reply'] },
    execute: async (_args: unknown, context?: ActionContext) => {
      const code = context?.slyData?.['tracing_code'];
      if (typeof code !== 'string') {
        return {
          ok: false,
          reason: 'No request was left in this chat. Use "Check a request" on the page with the code.',
        };
      }
      const result = await App.page.status(code);
      if (!result.ok) return result;
      return {
        ok: true,
        state: result.status.state,
        explanation: result.explanation,
        verified: result.verified,
        sly_data: result.status.reply === undefined ? undefined : { tracing_reply: result.status.reply },
      };
    },
  });
}
