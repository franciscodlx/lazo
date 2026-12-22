/**
 * What this portal shares with other agentic sites: its needs board and donation advice, read-only,
 * with every site. A newspaper or a volunteer group can call the ayuda_cdmx network and get the
 * same answers this page gives.
 */
import {
  ITEM_SCHEMA,
  NEEDS_BOARD_DESCRIPTION,
  NO_ARGS,
  WHERE_TO_BRING_DESCRIPTION,
  needsBoard,
  whereToBringAction,
} from '../lib/actions.ts';
import { Portal } from '../lib/portal.ts';

interface Registry {
  register(definition: object): void;
}

// The bridge page lives in bridge/; portal.json sits at the site root.
const portal = new Portal(new URL('../portal.json', location.href));

export function registerActions(actions: Registry): void {
  actions.register({
    name: 'needs_board',
    description: NEEDS_BOARD_DESCRIPTION,
    effect: 'read',
    availability: 'bridge',
    callerOrigins: ['*'],
    inputSchema: NO_ARGS,
    execute: () => needsBoard(portal),
  });
  actions.register({
    name: 'where_to_bring',
    description: WHERE_TO_BRING_DESCRIPTION,
    effect: 'read',
    availability: 'bridge',
    callerOrigins: ['*'],
    inputSchema: ITEM_SCHEMA,
    execute: (args: { item: string }) => whereToBringAction(portal, args),
  });
}
