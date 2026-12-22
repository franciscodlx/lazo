/**
 * The portal's operations as agent tools, shared by this page (site-actions.ts) and, for the
 * read-only ones, other agentic sites (bridge/bridge-actions.ts).
 */
import type { Portal } from './portal.ts';

export const NO_ARGS = { type: 'object', properties: {}, additionalProperties: false } as const;

export const ITEM_SCHEMA = {
  type: 'object',
  additionalProperties: false,
  required: ['item'],
  properties: {
    item: {
      type: 'string',
      minLength: 2,
      maxLength: 80,
      description: 'What the visitor wants to bring, in their words and language, e.g. "agua" or "blankets".',
    },
  },
} as const;

export const NEEDS_BOARD_DESCRIPTION =
  "What every shelter, hospital and field post found through the Lazo directory needs today, grouped by item, with each place's own words and page. Also lists places that could not be reached and places whose list is more than a day old. Changes nothing.";

export const WHERE_TO_BRING_DESCRIPTION =
  'Where an item helps: the places that asked for it (in their own words) and the places that asked people NOT to bring something like it (with their exact rule, which you must repeat). Works in Spanish or English. Changes nothing.';

export const LIST_PLACES_DESCRIPTION =
  "The places this portal reads, found through Lazo's public directory: name, kind, area, page and the partner tool that asks each one directly (hours, services, what not to bring). Changes nothing.";

export async function needsBoard(portal: Portal) {
  const board = await portal.load();
  return {
    ok: true,
    needs: board.rows.map((row) => ({
      need: row.en,
      places: row.places.map((p) => ({ place: p.name, theirWords: p.asked })),
    })),
    pages: Object.fromEntries(board.report.places.map((p) => [p.name, p.page])),
    possiblyOutOfDate: board.stale,
    unreachable: board.report.unreachable.map((p) => p.name),
    readAt: board.readAt.toISOString(),
  };
}

export async function whereToBringAction(portal: Portal, args: { item: string }) {
  const item = args.item.trim();
  if (item.length < 2) return { ok: false, reason: 'Say what you want to bring.' };
  const { board, advice } = await portal.advise(item);
  const page = (name: string) => board.report.places.find((p) => p.name === name)?.page;
  return {
    ok: true,
    item: advice.item,
    wantedAt: advice.wanted.map((p) => ({ place: p.name, theirWords: p.asked, page: page(p.name) })),
    pleaseDoNotBringTo: advice.refused.map((p) => ({
      place: p.name,
      theirRule: p.asked,
      page: page(p.name),
    })),
    unreachable: board.report.unreachable.map((p) => p.name),
  };
}

export async function listPlaces(portal: Portal) {
  const board = await portal.load();
  return {
    ok: true,
    foundThrough:
      board.discovery.source === 'desk'
        ? `Lazo's public directory at ${board.settings.desk.origin}/directory.json`
        : "this portal's own approved list (the Lazo directory could not be reached)",
    places: board.discovery.places.map((p) => ({
      name: p.name,
      kind: p.kind,
      locality: p.locality,
      page: `${p.origin}/`,
      partnerTool: p.network,
    })),
    listedButNotApprovedHere: board.discovery.notApproved.map((p) => p.name),
  };
}
