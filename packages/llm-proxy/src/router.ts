import { Readable } from 'node:stream';
import { pipeline } from 'node:stream/promises';
import type { ReadableStream as NodeReadableStream } from 'node:stream/web';
import express, { type Request, type Response } from 'express';
import { DEFAULT_POLICY, prepareCompletion, type Policy } from './policy.ts';

export interface ProxyOptions {
  /** The provider's OpenAI-compatible base URL, such as https://api.meta.ai/v1. */
  readonly upstream: string;
  /** The site's key. Undefined turns the router off: it answers 503 with a plain message. */
  readonly apiKey: string | undefined;
  readonly policy: Pick<Policy, 'model'> & Partial<Policy>;
  /** Calls per visitor (IP) per minute. */
  readonly perMinute?: number;
  /** Calls per day for the whole site: the spending ceiling. */
  readonly perDay?: number;
  readonly fetch?: typeof fetch;
  readonly now?: () => number;
  readonly timeoutMs?: number;
}

const OFF =
  'This site has no free AI allowance right now. To keep going, add your own key in ⚙ AI model settings. The search form works without one.';
const BUSY =
  'Too many messages from this connection. Wait a minute, or add your own key in ⚙ AI model settings.';
const SPENT =
  "Today's free AI allowance on this site is used up. To keep going, add your own key in ⚙ AI model settings.";
const DOWN =
  'The AI provider did not answer. Try again in a moment, or add your own key in ⚙ AI model settings.';

/**
 * Mount at the path the manifest names as `llm_router.base_url` (with `publisher_funded: true`).
 * The runtime then calls it with no key; refusals are short plain text, which the chat shows as
 * written. The visitor's own key never comes here: the runtime sends it to `byok_router`.
 */
export function llmRouter(options: ProxyOptions): express.Router {
  const policy: Policy = { ...DEFAULT_POLICY, ...options.policy };
  const send = options.fetch ?? fetch;
  const now = options.now ?? Date.now;
  const perMinute = options.perMinute ?? 20;
  const perDay = options.perDay ?? 2000;
  const minutes = new Map<string, { start: number; count: number }>();
  let day = { key: '', count: 0 };

  const router = express.Router();
  router.use(express.json({ limit: '512kb' }));

  router.get('/models', (_req, res) => {
    res.json({ object: 'list', data: [{ id: policy.model, object: 'model', owned_by: 'site' }] });
  });

  router.post('/chat/completions', async (req: Request, res: Response) => {
    const refuse = (status: number, text: string) => {
      res.status(status).type('text/plain').send(text);
    };
    if (options.apiKey === undefined || options.apiKey.length === 0) {
      refuse(503, OFF);
      return;
    }
    const t = now();
    const visitor = req.ip ?? 'unknown';
    const window = minutes.get(visitor);
    if (window === undefined || t - window.start >= 60_000) minutes.set(visitor, { start: t, count: 1 });
    else if (++window.count > perMinute) {
      refuse(429, BUSY);
      return;
    }
    if (minutes.size > 10_000) minutes.clear();
    const today = new Date(t).toISOString().slice(0, 10);
    if (day.key !== today) day = { key: today, count: 0 };
    if (++day.count > perDay) {
      refuse(429, SPENT);
      return;
    }

    const prepared = prepareCompletion(req.body, policy);
    if (!prepared.ok) {
      refuse(400, prepared.reason);
      return;
    }

    const abort = new AbortController();
    const timer = setTimeout(() => {
      abort.abort();
    }, options.timeoutMs ?? 85_000);
    res.on('close', () => {
      clearTimeout(timer);
      abort.abort();
    });
    try {
      const upstream = await send(`${options.upstream.replace(/\/$/, '')}/chat/completions`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${options.apiKey}` },
        body: JSON.stringify(prepared.body),
        signal: abort.signal,
      });
      if (!upstream.ok || upstream.body === null) {
        // Never pass the provider's body on: it may echo request details. The status is enough.
        refuse(upstream.status === 429 ? 429 : 502, upstream.status === 429 ? BUSY : DOWN);
        return;
      }
      res.status(200);
      res.setHeader('Content-Type', upstream.headers.get('content-type') ?? 'application/json');
      res.setHeader('Cache-Control', 'no-store');
      res.setHeader('X-Accel-Buffering', 'no');
      // pipeline, never .pipe(): a visitor who stops or closes the tab aborts the stream, and that
      // error must end this response only, not the whole server.
      await pipeline(Readable.fromWeb(upstream.body as NodeReadableStream), res);
    } catch {
      if (!res.headersSent) refuse(502, DOWN);
      else if (!res.destroyed) res.end();
    } finally {
      clearTimeout(timer);
    }
  });

  return router;
}
