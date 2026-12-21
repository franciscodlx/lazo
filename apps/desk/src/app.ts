import express from 'express';
import helmet from 'helmet';
import { serveSite, type PagePolicy } from '@lazo/site-host';

export interface DeskOptions {
  readonly siteDir: string;
  /** The site-funded model router, mounted at /api/llm/v1 (ADR 0008). */
  readonly llm?: express.Router;
  /** The pinned places' origins: the page fetches their check endpoints and frames their bridges. */
  readonly placeOrigins: readonly string[];
  readonly trustProxy?: boolean;
}

/**
 * The family desk's server is deliberately thin: it serves the static site and pays for model
 * calls. It stores nothing about families: searches go from the browser to each place, and
 * requests are kept in the browser.
 */
export function createDeskApp(options: DeskOptions): express.Express {
  const app = express();
  app.disable('x-powered-by');
  if (options.trustProxy === true) app.set('trust proxy', 1);
  app.use(
    helmet({
      contentSecurityPolicy: false,
      frameguard: false,
      crossOriginResourcePolicy: false,
      crossOriginEmbedderPolicy: false,
      // Places' windows (partner writes, "leave a request") must keep window.opener to answer.
      crossOriginOpenerPolicy: false,
    }),
  );
  app.get('/healthz', (_req, res) => {
    res.json({ ok: true });
  });
  if (options.llm !== undefined) app.use('/api/llm/v1', options.llm);
  const policy: PagePolicy = { connect: options.placeOrigins, frames: options.placeOrigins };
  serveSite(app, options.siteDir, policy);
  app.use((_req, res) => {
    res.status(404).type('text/plain').send('Not found');
  });
  return app;
}
