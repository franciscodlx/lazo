import { Readable } from 'node:stream';
import { pipeline } from 'node:stream/promises';
import type { ReadableStream as NodeReadableStream } from 'node:stream/web';
import express, { type Request, type Response } from 'express';

type FetchResponse = globalThis.Response;
import { DEFAULT_POLICY, prepareCompletion, type Policy } from './policy.ts';
import { classifyFailure, UpstreamHealth } from './upstream.ts';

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
  /** Where an exhausted provider account is reported (the server log by default). */
  readonly log?: (line: string) => void;
  /**
   * A second OpenAI-compatible provider, tried once when the first refuses or fails (ADR 0017), so a
   * spent account does not take the site's AI down. Its own model; same caps.
   */
  readonly fallback?:
    { readonly upstream: string; readonly apiKey: string; readonly model: string } | undefined;
}

const OFF =
  'This site has no free AI allowance right now. To keep going, add your own key in ⚙ AI model settings. The search form works without one.';
const BUSY =
  'Too many messages from this connection. Wait a minute, or add your own key in ⚙ AI model settings.';
const SPENT =
  "Today's free AI allowance on this site is used up. To keep going, add your own key in ⚙ AI model settings.";
const DOWN =
  'The AI provider did not answer. Try again in a moment, or add your own key in ⚙ AI model settings.';
const OUT_OF_QUOTA =
  "This site's AI allowance is used up for now. To keep going, add your own key in ⚙ AI model settings. Everything else on this page works without AI.";
const PROVIDER_BUSY =
  'The AI provider is busy right now. Try again in a moment, or add your own key in ⚙ AI model settings.';

/** The operator reads the server log. */
function logToServer(line: string): void {
  // eslint-disable-next-line no-console -- the one place the router writes to the log
  console.error(line);
}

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

  const health = new UpstreamHealth('llm router', options.log ?? logToServer, now);
  const fallbackHealth = new UpstreamHealth('llm router (fallback)', options.log ?? logToServer, now);

  const router = express.Router();
  router.use(express.json({ limit: '512kb' }));

  // For the operator and the deploy check: is the site's own AI working? Never the provider's words.
  router.get('/status', (_req, res) => {
    res.set('Cache-Control', 'no-store').json({
      configured: Boolean(options.apiKey),
      ...health.snapshot(),
      ...(options.fallback === undefined
        ? {}
        : {
            fallback: fallbackHealth.snapshot().upstream,
            // While the first provider rests (ADR 0021), every message goes to the fallback.
            ...(health.resting()
              ? { route: 'fallback', retryPrimaryAt: health.restingUntil() }
              : { route: 'primary' }),
          }),
    });
  });

  router.get('/models', (_req, res) => {
    res.json({ object: 'list', data: [{ id: policy.model, object: 'model', owned_by: 'site' }] });
  });

  router.post('/chat/completions', async (req: Request, res: Response) => {
    const refuse = (status: number, text: string) => {
      res.status(status).type('text/plain').send(text);
    };
    const key = options.apiKey;
    const primary = key !== undefined && key.length > 0;
    if (!primary && options.fallback === undefined) {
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
    const call = (base: string, key: string, body: object) =>
      send(`${base.replace(/\/$/, '')}/chat/completions`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${key}` },
        body: JSON.stringify(body),
        signal: abort.signal,
      });
    try {
      let upstream: FetchResponse | undefined;
      let route: 'primary' | 'fallback' = 'primary';
      let failure: 'quota' | 'key' | 'busy' | 'down' = 'down';
      // A spent account or refused key is skipped for a while when there is a fallback (ADR 0021).
      const skipPrimary = options.fallback !== undefined && health.resting();
      if (skipPrimary) failure = health.snapshot().upstream === 'key' ? 'key' : 'quota';
      if (primary && !skipPrimary) {
        try {
          upstream = await call(options.upstream, key, prepared.body);
          if (!upstream.ok || upstream.body === null) {
            // Never pass the provider's body on: it may echo request details. Only what it means.
            failure = upstream.ok ? 'down' : await classifyFailure(upstream);
            upstream = undefined;
          }
        } catch (error) {
          if (abort.signal.aborted) throw error;
        }
        health.record(upstream === undefined ? failure : 'ok');
      }
      if (upstream === undefined && options.fallback !== undefined && !abort.signal.aborted) {
        const fb = options.fallback;
        // Another provider: its model, the same token cap, no provider-specific knobs.
        const { reasoning_effort: _effort, max_completion_tokens: cap, ...rest } = prepared.body;
        const second = await call(fb.upstream, fb.apiKey, { ...rest, model: fb.model, max_tokens: cap });
        fallbackHealth.record(second.ok && second.body !== null ? 'ok' : await classifyFailure(second));
        if (second.ok && second.body !== null) {
          upstream = second;
          route = 'fallback';
        }
      }
      if (upstream === undefined) {
        if (failure === 'quota') refuse(503, OUT_OF_QUOTA);
        else if (failure === 'busy') refuse(429, PROVIDER_BUSY);
        else refuse(502, DOWN);
        return;
      }
      if (upstream.body === null) throw new Error('no body');
      res.status(200);
      res.setHeader('Content-Type', upstream.headers.get('content-type') ?? 'application/json');
      res.setHeader('Cache-Control', 'no-store');
      res.setHeader('X-Accel-Buffering', 'no');
      // Which provider answered: for the operator and the tests, never which key or account.
      res.setHeader('X-Lazo-Model-Route', route);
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
