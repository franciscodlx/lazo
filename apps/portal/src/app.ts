import express from 'express';
import helmet from 'helmet';
import { serveSite, type PagePolicy } from '@lazo/site-host';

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
  if (options.llm !== undefined) app.use('/api/llm/v1', options.llm);
  if (options.voice !== undefined) app.use('/api/voice', options.voice);
  const policy: PagePolicy = { connect: options.origins, frames: options.origins };
  serveSite(app, options.siteDir, policy);
  app.use((_req, res) => {
    res.status(404).type('text/plain').send('Not found');
  });
  return app;
}
