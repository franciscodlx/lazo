import express from 'express';
import helmet from 'helmet';
import { serveAgentFacts, serveSite, type PagePolicy } from '@lazo/site-host';

export interface PortalOptions {
  readonly siteDir: string;
  /** The site-funded model router, mounted at /api/llm/v1 (ADR 0008). */
  readonly llm?: express.Router;
  /** Speak instead of typing (ADR 0012), mounted at /api/voice. */
  readonly voice?: express.Router;
  /** The desk and the approved places: the page reads their public files and frames their bridges. */
  readonly origins: readonly string[];
  readonly trustProxy?: boolean;
}

/** What the portal tells the NANDA Index (ADR 0018). */
export const PORTAL_FACTS = {
  id: 'ayuda-cdmx',
  network: 'ayuda_cdmx',
  label: 'Ayuda CDMX (fictional relief portal built on Lazo)',
  description:
    "Tells donors and volunteers what shelters, hospitals and field posts need today, read live from each place's own agentic website (found through Lazo's public directory), and repeats each place's own rule about what not to bring. Never searches for people.",
  version: '1.0.0',
  provider: { name: 'Ayuda CDMX (fictional demo)' },
  jurisdiction: 'MX',
  endpoints: ['/ayuda_cdmx', '/agent-manifest.json'],
  skills: [
    {
      id: 'needs_board',
      description: 'What every place needs today, grouped by item, with each place’s own words.',
      inputModes: ['application/json'],
      outputModes: ['application/json'],
      supportedLanguages: ['es', 'en'],
    },
    {
      id: 'where_to_bring',
      description: 'Where an item helps, and where a place asked people not to bring it (its exact rule).',
      inputModes: ['text/plain'],
      outputModes: ['application/json'],
      supportedLanguages: ['es', 'en'],
    },
  ],
  retention: 'Nothing is stored: the page reads public facts from each place.',
} as const;

/**
 * The portal's server only serves its static site and pays for model calls. It keeps nothing:
 * the page reads the desk's directory and each place's public facts straight from the browser.
 */
export function createPortalApp(options: PortalOptions): express.Express {
  const app = express();
  app.disable('x-powered-by');
  if (options.trustProxy === true) app.set('trust proxy', 1);
  app.use(
    helmet({
      contentSecurityPolicy: false,
      frameguard: false,
      crossOriginResourcePolicy: false,
      crossOriginEmbedderPolicy: false,
      // Partner windows must keep window.opener (ADR 0009).
      crossOriginOpenerPolicy: false,
    }),
  );
  app.get('/healthz', (_req, res) => {
    res.json({ ok: true });
  });
  serveAgentFacts(app, PORTAL_FACTS);
  if (options.llm !== undefined) app.use('/api/llm/v1', options.llm);
  if (options.voice !== undefined) app.use('/api/voice', options.voice);
  const policy: PagePolicy = { connect: options.origins, frames: options.origins };
  serveSite(app, options.siteDir, policy);
  app.use((_req, res) => {
    res.status(404).type('text/plain').send('Not found');
  });
  return app;
}
