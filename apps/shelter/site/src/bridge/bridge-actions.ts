/**
 * What this shelter shares with other agentic sites (spec 3.2, linking.md). The bridge loads this
 * module in a hidden frame on the shelter's origin when another site's agent calls this network.
 *
 * - get_shelter_info and check_person are shared with every site ("*"): they return only public
 *   facts and privacy-preserving, signed answers (ADR 0002).
 * - leave_request opens this shelter's own window, where the family types how to reach them; it
 *   is shared only with the family desks this shelter trusts (never "*").
 */
import {
  CHECK_PERSON_DESCRIPTION,
  PERSON_SCHEMA,
  SHELTER_INFO_DESCRIPTION,
  checkPerson,
  getShelterInfo,
} from '../lib/actions.ts';
import { LeaveRequestWindow } from './leave-request-window.ts';

interface Registry {
  register(definition: object): void;
}

export const EVERY_SITE = ['*'];

/** Filled in at build time from LAZO_DESK_ORIGINS (see scripts/build-site.ts). */
declare const __LAZO_DESK_ORIGINS__: string[];
export const DESK_ORIGINS: string[] = __LAZO_DESK_ORIGINS__;

export function registerActions(actions: Registry): void {
  actions.register({
    name: 'get_shelter_info',
    description: SHELTER_INFO_DESCRIPTION,
    effect: 'read',
    availability: 'bridge',
    callerOrigins: EVERY_SITE,
    inputSchema: { type: 'object', properties: {}, additionalProperties: false },
    execute: getShelterInfo,
  });
  actions.register({
    name: 'check_person',
    description: CHECK_PERSON_DESCRIPTION,
    effect: 'read',
    availability: 'bridge',
    callerOrigins: EVERY_SITE,
    inputSchema: PERSON_SCHEMA,
    execute: checkPerson,
  });
  if (DESK_ORIGINS.length > 0) actions.register(LeaveRequestWindow.definition(DESK_ORIGINS));
}
