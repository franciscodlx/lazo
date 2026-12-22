/**
 * The portal's one source of truth in the browser, shared by the page's own forms and the agent's
 * actions (the same rule as the shelter site, ADR 0007): settings, discovered places, needs.
 */
import { aggregateNeeds, isStale, whereToBring, type DonationAdvice, type NeedRow } from './needs.ts';
import {
  discoverPlaces,
  readNeeds,
  type Discovery,
  type NeedsReport,
  type PortalSettings,
} from './places.ts';

export interface Board {
  readonly settings: PortalSettings;
  readonly discovery: Discovery;
  readonly report: NeedsReport;
  readonly rows: readonly NeedRow[];
  /** Places whose facts are more than a day old. */
  readonly stale: readonly string[];
  readonly readAt: Date;
}

const FRESH_MS = 60_000;

export class Portal {
  private board: Promise<Board> | undefined;
  private boardAt = 0;

  constructor(
    /** Where portal.json is: the page and the bridge (one folder down) differ. */
    private readonly settingsUrl: string | URL = 'portal.json',
    private readonly fetcher: typeof fetch = (input, init) => fetch(input, init),
    private readonly now: () => Date = () => new Date(),
  ) {}

  /** The board, read at most once a minute unless `fresh` is asked. */
  load(fresh = false): Promise<Board> {
    const age = this.now().getTime() - this.boardAt;
    if (this.board === undefined || fresh || age > FRESH_MS) {
      this.boardAt = this.now().getTime();
      this.board = this.read().catch((error: unknown) => {
        this.board = undefined;
        throw error;
      });
    }
    return this.board;
  }

  async advise(item: string): Promise<{ board: Board; advice: DonationAdvice }> {
    const board = await this.load();
    return { board, advice: whereToBring(item, board.report.places) };
  }

  private async read(): Promise<Board> {
    const response = await this.fetcher(this.settingsUrl, { credentials: 'omit' });
    if (!response.ok) throw new Error(`portal.json answered ${response.status}`);
    const settings = (await response.json()) as PortalSettings;
    const discovery = await discoverPlaces(settings, this.fetcher);
    const report = await readNeeds(discovery.places, this.fetcher);
    const readAt = this.now();
    return {
      settings,
      discovery,
      report,
      rows: aggregateNeeds(report.places),
      stale: report.places.filter((p) => isStale(p.updatedAt, readAt)).map((p) => p.name),
      readAt,
    };
  }
}

export const App = { portal: new Portal() };
