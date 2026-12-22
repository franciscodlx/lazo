/** The portal's operations as this page's agent tools (agent-manifest.json → actions). */
import {
  ITEM_SCHEMA,
  LIST_PLACES_DESCRIPTION,
  NEEDS_BOARD_DESCRIPTION,
  NO_ARGS,
  WHERE_TO_BRING_DESCRIPTION,
  listPlaces,
  needsBoard,
  whereToBringAction,
} from './lib/actions.ts';
import { App } from './lib/portal.ts';

interface Registry {
  register(definition: object): void;
}

export function registerActions(actions: Registry): void {
  actions.register({
    name: 'needs_board',
    description: NEEDS_BOARD_DESCRIPTION,
    effect: 'read',
    inputSchema: NO_ARGS,
    execute: () => needsBoard(App.portal),
  });
  actions.register({
    name: 'where_to_bring',
    description: WHERE_TO_BRING_DESCRIPTION,
    effect: 'read',
    inputSchema: ITEM_SCHEMA,
    execute: (args: { item: string }) => whereToBringAction(App.portal, args),
  });
  actions.register({
    name: 'list_places',
    description: LIST_PLACES_DESCRIPTION,
    effect: 'read',
    inputSchema: NO_ARGS,
    execute: () => listPlaces(App.portal),
  });
}
