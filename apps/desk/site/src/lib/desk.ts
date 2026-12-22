import type { PersonQuery } from '@lazo/protocol';
import {
  describeSought,
  isRequestLeftMessage,
  publishedSuccession,
  searchFragment,
  type KeyTrust,
  type PinnedPlace,
  type Refusal,
} from '@lazo/web-kit';
import { askToContact } from './consent.ts';
import { loadDirectory, placeById, placeByOrigin, type Directory } from './directory.ts';
import { SavedRequests, type SavedRequest } from './requests.ts';
import {
  checkStatus,
  summarize,
  sweep,
  type PlaceResult,
  type StatusOutcome,
  type SweepSummary,
} from './sweep.ts';

type Listener = () => void;

export interface Search {
  readonly query: PersonQuery;
  readonly results: readonly PlaceResult[];
  readonly summary: SweepSummary;
}

export interface RequestView {
  readonly request: SavedRequest;
  readonly place: PinnedPlace | undefined;
  readonly status?: StatusOutcome | undefined;
}

/**
 * The family desk's operations. The page's buttons and the agent's actions call the same methods,
 * and both go through the same consent card before any place is contacted.
 */
export class Desk {
  private directoryPromise: Promise<Directory> | undefined;
  private readonly listeners = new Set<Listener>();
  readonly requests = new SavedRequests(localStorage);
  lastSearch: Search | undefined;
  statuses = new Map<string, StatusOutcome>();

  directory(): Promise<Directory> {
    this.directoryPromise ??= loadDirectory();
    return this.directoryPromise;
  }

  /** Revoked keys from the directory, and each place's published rotations (ADR 0014). */
  private readonly succession = publishedSuccession();
  private async trust(): Promise<KeyTrust> {
    const { revoked = [] } = await this.directory();
    return { revoked: new Set(revoked.map((r) => r.keyId)), succession: this.succession };
  }

  onChange(listener: Listener): void {
    this.listeners.add(listener);
  }

  /** Asks the visitor which places to contact, then asks them all. */
  async search(query: PersonQuery): Promise<Search | Refusal> {
    const { places } = await this.directory();
    const chosen = await askToContact(places, query);
    if (chosen === undefined)
      return { ok: false, reason: 'The visitor chose not to ask any place. Nothing was sent.' };
    const results = await sweep(query, chosen, { trust: await this.trust() });
    this.lastSearch = { query, results, summary: summarize(results) };
    this.emit();
    return this.lastSearch;
  }

  /** Opens the place's own page with the search filled in; it posts the code back here. */
  openPlace(place: PinnedPlace, query: PersonQuery): void {
    window.open(`${place.origin}/${searchFragment(query)}`, '_blank');
  }

  remember(shelterId: string, code: string, sought: string): Promise<boolean> {
    return this.directory().then((directory) => {
      if (placeById(directory, shelterId) === undefined) return false;
      const added = this.requests.add({ shelterId, code, sought, savedAt: new Date().toISOString() });
      this.emit();
      return added;
    });
  }

  async views(): Promise<RequestView[]> {
    const directory = await this.directory();
    return this.requests.list().map((request) => ({
      request,
      place: placeById(directory, request.shelterId),
      status: this.statuses.get(`${request.shelterId}/${request.code}`),
    }));
  }

  /** Checks every saved request at the place that holds it. Sends only the code. */
  async refreshStatuses(): Promise<RequestView[]> {
    const views = await this.views();
    const trust = await this.trust();
    await Promise.all(
      views.map(async (view) => {
        if (view.place === undefined) return;
        this.statuses.set(
          `${view.request.shelterId}/${view.request.code}`,
          await checkStatus(view.place, view.request.code, { trust }),
        );
      }),
    );
    this.emit();
    return this.views();
  }

  forget(shelterId: string, code: string): void {
    this.requests.remove(shelterId, code);
    this.statuses.delete(`${shelterId}/${code}`);
    this.emit();
  }

  /** Codes posted back by a place's page that this desk opened. Only pinned origins count. */
  listenForCodes(): void {
    window.addEventListener('message', (event: MessageEvent) => {
      void this.directory().then(async (directory) => {
        const place = placeByOrigin(directory, event.origin);
        if (place === undefined || !isRequestLeftMessage(event.data) || event.data.shelterId !== place.id)
          return;
        const sought = this.lastSearch === undefined ? 'Your search' : describeSought(this.lastSearch.query);
        await this.remember(place.id, event.data.code, sought);
      });
    });
  }

  private emit(): void {
    for (const listener of this.listeners) listener();
  }
}

export const App = { desk: new Desk() };
