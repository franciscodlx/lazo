/**
 * Mounts the reference runtime in the page's assistant section (from the agentify-website
 * template). The one irreversible action, leave_request, is confirmed in this shelter's own form,
 * where the family also types how to reach them; nothing they type reaches the model.
 */
import { askForContact } from './lib/contact-form.ts';
import { PendingContact } from './lib/pending-contact.ts';
import { App, toQuery, type PersonArgs } from './lib/shelter-page.ts';

interface ReviewItem {
  readonly action: string;
  readonly origin: string;
  readonly effect: string;
  readonly arguments: Record<string, unknown>;
}

interface Engine {
  onActionConfirm: (items: ReviewItem[]) => Promise<boolean>;
  onConsent: (info: unknown) => Promise<string | undefined>;
  mockLLM?: boolean;
  publisherFundedLLM?: boolean;
  byokKey?: string;
}

const GREETING =
  'I can tell you about this place, check whether someone you are looking for may be here, and leave a request for them. The person decides whether to answer you.';

let defaultReview: Engine['onActionConfirm'];
let defaultConsent: Engine['onConsent'];

async function start(): Promise<void> {
  const status = document.getElementById('assistant-status');
  const siteBase = new URL('./', import.meta.url).href;
  try {
    const runtimeUrl = new URL('runtime/index.js', siteBase).href;
    const { boot } = (await import(/* @vite-ignore */ runtimeUrl)) as {
      boot: (selector: string, options: object) => Promise<{ engine: Engine }>;
    };
    const booted = await boot('#agent-app', {
      originUrl: siteBase,
      sandboxWorkerUrl: new URL('runtime/sandbox-worker.js', siteBase).href,
    });
    const engine = booted.engine;
    defaultReview = engine.onActionConfirm;
    engine.onActionConfirm = review;
    defaultConsent = engine.onConsent;
    engine.onConsent = consent;
    const needsKey =
      engine.mockLLM !== true &&
      engine.publisherFundedLLM !== true &&
      (!engine.byokKey || engine.byokKey === 'demo');
    if (status) {
      status.textContent = needsKey
        ? 'The assistant needs an AI provider key: add it in AI model settings below. The search form above works without one.'
        : 'Assistant connected to this page.';
    }
    if (!needsKey) {
      const first = document.querySelector('#ns-msgs .ns-msg.bot');
      if (first) first.textContent = GREETING;
    }
  } catch (error) {
    // The page keeps working without the assistant: the search form needs no model.
    if (status) status.textContent = 'The assistant could not load. You can still use the search form above.';
    // eslint-disable-next-line no-console -- the only trace a visitor's devtools get of a failed boot
    console.error('Assistant startup failed', error);
  }
}

/** This page's form for its own leave_request; the runtime's dialog for everything else. */
async function review(items: ReviewItem[]): Promise<boolean> {
  const pageOrigin = location.origin;
  const own = items.filter((item) => item.origin === pageOrigin && isLeaveRequest(item.action));
  if (own.length > 0 && items.length > 1) {
    throw new Error('Nothing ran. Leaving a request needs its own confirmation: ask for it on its own.');
  }
  const [item] = own;
  if (item === undefined) {
    const confirmed = await defaultReview(items);
    keepFocusInChat();
    return confirmed;
  }
  const query = toQuery(item.arguments as unknown as PersonArgs);
  if ('ok' in query) throw new Error(query.reason);
  const seeker = await askForContact((await App.page.info()).name, query);
  keepFocusInChat();
  if (seeker === undefined) return false;
  PendingContact.put(seeker);
  return true;
}

function isLeaveRequest(action: string): boolean {
  return action === 'leave_request' || action === 'website_leave_request';
}

async function consent(info: unknown): Promise<string | undefined> {
  const answer = defaultConsent(info);
  const cards = document.querySelectorAll('#ns-msgs .ns-consent');
  const card = cards[cards.length - 1];
  const title = card?.querySelector<HTMLElement>('.ns-consent-title');
  if (card && title) {
    card.setAttribute('role', 'group');
    card.setAttribute('aria-label', title.textContent);
    const active = document.activeElement;
    if (!active || active === document.body || active.closest('#agent-app')) {
      title.tabIndex = -1;
      title.focus();
    }
  }
  const decision = await answer;
  keepFocusInChat();
  return decision;
}

function keepFocusInChat(): void {
  if (document.activeElement === document.body || document.activeElement === null) {
    document.querySelector<HTMLElement>('#ns-input')?.focus();
  }
}

void start();
