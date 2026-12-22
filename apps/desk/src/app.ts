import express from 'express';
import helmet from 'helmet';
import { serveSite, type PagePolicy } from '@lazo/site-host';
import type { PinnedDirectory } from './directory.ts';

export interface DeskOptions {
  readonly siteDir: string;
  /** The site-funded model router, mounted at /api/llm/v1 (ADR 0008). */
  readonly llm?: express.Router;
  /** Speak instead of typing (ADR 0012), mounted at /api/voice. */
  readonly voice?: express.Router;
  /** The places' origins: the page fetches their check endpoints and frames their bridges. */
  readonly placeOrigins: readonly string[];
  /** The pinned directory, read when asked: undefined until the places are pinned (ADR 0011). */
  readonly directory: () => PinnedDirectory | undefined;
  readonly trustProxy?: boolean;
}

/**
 * The family desk's server is deliberately thin: it serves the static site, publishes the pinned
 * directory and pays for model calls. It stores nothing about families: searches go from the
 * browser to each place, and requests are kept in the browser.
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
    res.json({ ok: true, pinned: options.directory() !== undefined });
  });
  app.get('/directory.json', (_req, res) => {
    res.set('Access-Control-Allow-Origin', '*').set('Cache-Control', 'no-cache');
    const directory = options.directory();
    if (directory === undefined) {
      res.status(503).type('text/plain').send('The directory is not pinned yet.');
      return;
    }
    res.json(directory);
  });
  if (options.llm !== undefined) app.use('/api/llm/v1', options.llm);
  if (options.voice !== undefined) app.use('/api/voice', options.voice);
  const policy: PagePolicy = { connect: options.placeOrigins, frames: options.placeOrigins };
  serveSite(app, options.siteDir, policy);
  app.use((_req, res) => {
    res.status(404).type('text/plain').send('Not found');
  });
  return app;
}
