import { tr } from './i18n.ts';

/**
 * Boots the challenge's reference runtime in a page's assistant section (from the
 * agentify-website template), the same way on every Lazo site. A site may take over the
 * confirmation of its own irreversible actions with `review`; everything else gets the runtime's
 * own dialog and consent card.
 */
export interface ReviewItem {
  readonly action: string;
  readonly origin: string;
  readonly effect: string;
  readonly arguments: Record<string, unknown>;
}

type Review = (items: ReviewItem[]) => Promise<boolean>;

interface Engine {
  onActionConfirm: Review;
  onConsent: (info: unknown) => Promise<string | undefined>;
  mockLLM?: boolean;
  publisherFundedLLM?: boolean;
  byokKey?: string;
}

export interface MountOptions {
  readonly greeting: string;
  /** Called first; return undefined to let the runtime's dialog handle these items. */
  readonly review?: (items: ReviewItem[]) => Promise<boolean | undefined>;
  readonly keyMessage?: string;
}

export async function mountAssistant(options: MountOptions): Promise<void> {
  const status = document.getElementById('assistant-status');
  const siteBase = new URL('./', document.baseURI).href;
  try {
    const runtimeUrl = new URL('runtime/index.js', siteBase).href;
    const { boot } = (await import(/* @vite-ignore */ runtimeUrl)) as {
      boot: (selector: string, options: object) => Promise<{ engine: Engine }>;
    };
    const { engine } = await boot('#agent-app', {
      originUrl: siteBase,
      sandboxWorkerUrl: new URL('runtime/sandbox-worker.js', siteBase).href,
    });
    const defaultReview = engine.onActionConfirm;
    engine.onActionConfirm = async (items) => {
      const own = options.review === undefined ? undefined : await options.review(items);
      const confirmed = own ?? (await defaultReview(items));
      keepFocusInChat();
      return confirmed;
    };
    const defaultConsent = engine.onConsent;
    engine.onConsent = async (info) => {
      const answer = defaultConsent(info);
      focusConsentCard();
      const decision = await answer;
      keepFocusInChat();
      return decision;
    };
    const needsKey =
      engine.mockLLM !== true &&
      engine.publisherFundedLLM !== true &&
      (!engine.byokKey || engine.byokKey === 'demo');
    if (status) {
      status.textContent = needsKey
        ? (options.keyMessage ??
          tr(
            'The assistant needs an AI provider key: add it in AI model settings below. The forms above work without one.',
            'El asistente necesita una clave de un proveedor de IA: agrégala abajo, en la configuración del modelo. Los formularios de arriba funcionan sin ella.',
          ))
        : tr('Assistant connected to this page.', 'Asistente conectado a esta página.');
    }
    if (!needsKey) {
      const first = document.querySelector('#ns-msgs .ns-msg.bot');
      if (first) first.textContent = options.greeting;
    }
  } catch (error) {
    if (status)
      status.textContent = tr(
        'The assistant could not load. You can still use the forms above.',
        'El asistente no pudo cargar. Aún puedes usar los formularios de arriba.',
      );
    // eslint-disable-next-line no-console -- the only trace a visitor's devtools get of a failed boot
    console.error('Assistant startup failed', error);
  }
}

/** Names the newest consent card for screen readers and moves focus to its title. */
function focusConsentCard(): void {
  const cards = document.querySelectorAll('#ns-msgs .ns-consent');
  const card = cards[cards.length - 1];
  const title = card?.querySelector<HTMLElement>('.ns-consent-title');
  if (!card || !title) return;
  card.setAttribute('role', 'group');
  card.setAttribute('aria-label', title.textContent);
  const active = document.activeElement;
  if (!active || active === document.body || active.closest('#agent-app')) {
    title.tabIndex = -1;
    title.focus();
  }
}

function keepFocusInChat(): void {
  if (document.activeElement === document.body || document.activeElement === null) {
    document.querySelector<HTMLElement>('#ns-input')?.focus();
  }
}
