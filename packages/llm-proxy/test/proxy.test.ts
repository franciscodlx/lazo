import express from 'express';
import request from 'supertest';
import { describe, expect, it } from 'vitest';
import { llmRouter, prepareCompletion, type ProxyOptions } from '../src/index.ts';

const POLICY = {
  model: 'muse-spark-1.3',
  maxCompletionTokens: 1000,
  reasoningEffort: 'low' as const,
  maxMessages: 4,
  maxTools: 2,
};
const CHAT = {
  model: 'gpt-5-expensive',
  stream: true,
  messages: [{ role: 'user', content: 'hola' }],
  max_tokens: 99999,
  user: 'x',
};

describe('prepareCompletion', () => {
  it('pins the model, caps tokens, sets the effort and drops unknown fields', () => {
    const prepared = prepareCompletion(CHAT, POLICY);
    expect(prepared).toEqual({
      ok: true,
      body: {
        model: 'muse-spark-1.3',
        stream: true,
        messages: CHAT.messages,
        max_completion_tokens: 1000,
        reasoning_effort: 'low',
      },
    });
  });

  it('keeps a smaller token request and the tool fields', () => {
    const tools = [{ type: 'function', function: { name: 'a' } }];
    const prepared = prepareCompletion(
      { messages: [{}], max_completion_tokens: 300, tools, tool_choice: 'auto' },
      POLICY,
    );
    expect(prepared.ok && prepared.body).toMatchObject({
      max_completion_tokens: 300,
      tools,
      tool_choice: 'auto',
    });
    expect(prepareCompletion({ messages: [{}] }, { ...POLICY, reasoningEffort: undefined })).toMatchObject({
      ok: true,
      body: { max_completion_tokens: 1000 },
    });
  });

  it('refuses what is not a chat, too long, or with too many tools', () => {
    expect(prepareCompletion('x', POLICY).ok).toBe(false);
    expect(prepareCompletion([], POLICY).ok).toBe(false);
    expect(prepareCompletion({ messages: [] }, POLICY).ok).toBe(false);
    expect(prepareCompletion({ messages: [1, 2, 3, 4, 5] }, POLICY)).toMatchObject({
      ok: false,
      reason: /Start a new chat/,
    });
    expect(prepareCompletion({ messages: [1], tools: [1, 2, 3] }, POLICY).ok).toBe(false);
    expect(prepareCompletion({ messages: [1], tools: 'x' }, POLICY).ok).toBe(false);
  });
});

function app(options: Partial<ProxyOptions> & { fetch: typeof fetch }) {
  const server = express();
  server.use(
    '/api/llm/v1',
    llmRouter({ upstream: 'https://api.example/v1/', apiKey: 'secret-key', policy: POLICY, ...options }),
  );
  return server;
}

function sse(): Response {
  return new Response('data: {"choices":[{"delta":{"content":"hi"}}]}\n\ndata: [DONE]\n\n', {
    status: 200,
    headers: { 'content-type': 'text/event-stream' },
  });
}

describe('llmRouter', () => {
  it('adds the site key, sends the prepared body and streams the answer back', async () => {
    const calls: { url: string; init: RequestInit }[] = [];
    const fake = ((url: string, init: RequestInit) => {
      calls.push({ url, init });
      return Promise.resolve(sse());
    }) as unknown as typeof fetch;

    const res = await request(app({ fetch: fake }))
      .post('/api/llm/v1/chat/completions')
      .set('Authorization', 'Bearer visitor')
      .send(CHAT)
      .expect(200);

    expect(res.headers['content-type']).toMatch(/event-stream/);
    expect(res.text).toContain('[DONE]');
    expect(calls[0]?.url).toBe('https://api.example/v1/chat/completions');
    expect((calls[0]?.init.headers as Record<string, string>)['Authorization']).toBe('Bearer secret-key');
    expect(JSON.parse(calls[0]?.init.body as string)).toMatchObject({
      model: 'muse-spark-1.3',
      max_completion_tokens: 1000,
    });
  });

  it('lists only the site model', async () => {
    const res = await request(app({ fetch: fetch }))
      .get('/api/llm/v1/models')
      .expect(200);
    expect((res.body as { data: { id: string }[] }).data.map((m) => m.id)).toEqual(['muse-spark-1.3']);
  });

  it('answers in plain text when off, refused, limited or failing, without the provider body', async () => {
    const never = (() => Promise.reject(new Error('should not call'))) as unknown as typeof fetch;
    const off = await request(app({ fetch: never, apiKey: undefined }))
      .post('/api/llm/v1/chat/completions')
      .send(CHAT)
      .expect(503);
    expect(off.text).toMatch(/add your own key/);
    expect(off.headers['content-type']).toMatch(/text\/plain/);

    await request(app({ fetch: never }))
      .post('/api/llm/v1/chat/completions')
      .send({ messages: [] })
      .expect(400);

    const leaky = (() =>
      Promise.resolve(new Response('secret-key leaked', { status: 500 }))) as unknown as typeof fetch;
    const down = await request(app({ fetch: leaky }))
      .post('/api/llm/v1/chat/completions')
      .send(CHAT)
      .expect(502);
    expect(down.text).not.toContain('secret');

    const busy = (() => Promise.resolve(new Response('', { status: 429 }))) as unknown as typeof fetch;
    await request(app({ fetch: busy }))
      .post('/api/llm/v1/chat/completions')
      .send(CHAT)
      .expect(429);

    const broken = (() => Promise.reject(new Error('network'))) as unknown as typeof fetch;
    await request(app({ fetch: broken }))
      .post('/api/llm/v1/chat/completions')
      .send(CHAT)
      .expect(502);
  });

  it('limits each visitor per minute and the whole site per day', async () => {
    let t = Date.UTC(2027, 0, 5, 10);
    const ok = (() => Promise.resolve(sse())) as unknown as typeof fetch;
    const server = app({ fetch: ok, perMinute: 2, perDay: 3, now: () => t });
    const post = () => request(server).post('/api/llm/v1/chat/completions').send(CHAT);

    expect((await post()).status).toBe(200);
    expect((await post()).status).toBe(200);
    expect((await post()).text).toMatch(/Too many messages/);
    t += 60_000;
    expect((await post()).status).toBe(200);
    t += 60_000;
    expect((await post()).text).toMatch(/allowance on this site is used up/);
    t += 24 * 60 * 60_000;
    expect((await post()).status).toBe(200);
  });
});

describe('a visitor who stops mid-answer', () => {
  it('ends that response only: the server keeps answering', async () => {
    const { createServer } = await import('node:http');
    let upstreamAborted = false;
    // An upstream that sends one chunk, then waits forever (until aborted).
    const slow: typeof fetch = (_url, init) => {
      const body = new ReadableStream<Uint8Array>({
        start(controller) {
          controller.enqueue(new TextEncoder().encode('data: {"choices":[]}\n\n'));
          init?.signal?.addEventListener('abort', () => {
            upstreamAborted = true;
            controller.error(new DOMException('This operation was aborted', 'AbortError'));
          });
        },
      });
      return Promise.resolve(new Response(body, { headers: { 'Content-Type': 'text/event-stream' } }));
    };
    const app = express();
    app.use(
      '/v1',
      llmRouter({ upstream: 'https://up.example/v1', apiKey: 'k', policy: { model: 'm' }, fetch: slow }),
    );
    const server = createServer(app);
    await new Promise<void>((resolve) => server.listen(0, resolve));
    const { port } = server.address() as { port: number };
    const url = `http://127.0.0.1:${port}/v1/chat/completions`;
    const body = JSON.stringify({ messages: [{ role: 'user', content: 'hola' }], stream: true });
    const stop = new AbortController();
    const first = await fetch(url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body,
      signal: stop.signal,
    });
    const reader = first.body?.getReader();
    await reader?.read();
    stop.abort();
    await expect.poll(() => upstreamAborted).toBe(true);
    // The server is still up and answers the next call.
    const models = await fetch(`http://127.0.0.1:${port}/v1/models`);
    expect(models.status).toBe(200);
    await new Promise<void>((resolve) =>
      server.close(() => {
        resolve();
      }),
    );
  });
});

describe('a provider that refuses (ADR 0017)', () => {
  const chat = { messages: [{ role: 'user', content: 'hola' }] };
  const refusing = (status: number, body: unknown) =>
    (() => Promise.resolve(new Response(JSON.stringify(body), { status }))) as unknown as typeof fetch;
  const mount = (fetcher: typeof fetch, log: string[]) => {
    const app = express();
    app.use(
      '/v1',
      llmRouter({
        upstream: 'https://up.example/v1',
        apiKey: 'k',
        policy: { model: 'm' },
        fetch: fetcher,
        log: (l) => log.push(l),
      }),
    );
    return app;
  };

  it('a spent account is not "too many messages": it says the allowance is used up, and logs it once', async () => {
    const log: string[] = [];
    const app = mount(
      refusing(429, {
        error: {
          type: 'insufficient_quota',
          code: 'organization_spend_limit_exceeded',
          message: 'secret team id 123',
        },
      }),
      log,
    );
    const first = await request(app).post('/v1/chat/completions').send(chat).expect(503);
    expect(first.text).toMatch(/allowance is used up/);
    expect(first.text).not.toMatch(/secret|123|Too many/);
    await request(app).post('/v1/chat/completions').send(chat).expect(503);
    expect(log).toHaveLength(1);
    expect((await request(app).get('/v1/status').expect(200)).body).toMatchObject({
      configured: true,
      upstream: 'quota',
    });
  });

  it('a provider rate limit is "busy", and anything else is "did not answer"', async () => {
    const busy = await request(mount(refusing(429, { error: { type: 'rate_limit' } }), []))
      .post('/v1/chat/completions')
      .send(chat)
      .expect(429);
    expect(busy.text).toMatch(/provider is busy/);
    await request(mount(refusing(500, {}), []))
      .post('/v1/chat/completions')
      .send(chat)
      .expect(502);
    await request(mount(refusing(402, {}), []))
      .post('/v1/chat/completions')
      .send(chat)
      .expect(503);
  });

  it('reports a healthy provider after an answer, and unknown before any', async () => {
    const ok = (() =>
      Promise.resolve(new Response('data: {}\n\n', { status: 200 }))) as unknown as typeof fetch;
    const app = mount(ok, []);
    expect((await request(app).get('/v1/status')).body).toEqual({ configured: true, upstream: 'unknown' });
    await request(app).post('/v1/chat/completions').send(chat).expect(200);
    expect((await request(app).get('/v1/status')).body).toMatchObject({ upstream: 'ok' });
  });
});

describe('a fallback provider (ADR 0017)', () => {
  const chat = { messages: [{ role: 'user', content: 'hola' }] };

  it('takes over when the first account is spent, with its own model and the same cap', async () => {
    const calls: { url: string; body: Record<string, unknown>; auth: string }[] = [];
    const fetcher = ((url: string, init: RequestInit) => {
      const body = JSON.parse(init.body as string) as Record<string, unknown>;
      calls.push({ url, body, auth: String((init.headers as Record<string, string>)['Authorization']) });
      return Promise.resolve(
        url.startsWith('https://muse.example')
          ? new Response(JSON.stringify({ error: { type: 'insufficient_quota' } }), { status: 429 })
          : new Response('data: {"ok":true}\n\n', { status: 200 }),
      );
    }) as unknown as typeof fetch;
    const app = express();
    app.use(
      '/v1',
      llmRouter({
        upstream: 'https://muse.example/v1',
        apiKey: 'muse-key',
        policy: { model: 'muse-spark-1.3', maxCompletionTokens: 900 },
        fetch: fetcher,
        log: () => undefined,
        fallback: { upstream: 'https://other.example/v1', apiKey: 'other-key', model: 'other-model' },
      }),
    );
    const answer = await request(app).post('/v1/chat/completions').send(chat).expect(200);
    expect(answer.text).toContain('"ok":true');
    expect(calls.map((c) => c.url)).toEqual([
      'https://muse.example/v1/chat/completions',
      'https://other.example/v1/chat/completions',
    ]);
    expect(calls[1]?.auth).toBe('Bearer other-key');
    expect(calls[1]?.body).toMatchObject({ model: 'other-model', max_tokens: 900 });
    expect(calls[1]?.body).not.toHaveProperty('reasoning_effort');
    expect((await request(app).get('/v1/status')).body).toMatchObject({ upstream: 'quota', fallback: 'ok' });
  });

  it('rests a spent first provider for ten minutes, then tries it again (ADR 0021)', async () => {
    let now = Date.parse('2027-01-05T10:00:00Z');
    const urls: string[] = [];
    const fetcher = ((url: string) => {
      urls.push(url);
      return Promise.resolve(
        url.startsWith('https://muse.example')
          ? new Response(JSON.stringify({ error: { type: 'insufficient_quota' } }), { status: 429 })
          : new Response('data: {"ok":true}\n\n', { status: 200 }),
      );
    }) as unknown as typeof fetch;
    const app = express();
    app.use(
      '/v1',
      llmRouter({
        upstream: 'https://muse.example/v1',
        apiKey: 'muse-key',
        policy: { model: 'muse-spark-1.3' },
        fetch: fetcher,
        now: () => now,
        log: () => undefined,
        fallback: { upstream: 'https://other.example/v1', apiKey: 'other-key', model: 'other-model' },
      }),
    );
    const first = await request(app).post('/v1/chat/completions').send(chat).expect(200);
    expect(first.headers['x-lazo-model-route']).toBe('fallback');
    expect(urls).toHaveLength(2);

    // While it rests, messages go straight to the fallback: no refusal to wait for each time.
    now += 60_000;
    await request(app).post('/v1/chat/completions').send(chat).expect(200);
    expect(urls.slice(2)).toEqual(['https://other.example/v1/chat/completions']);
    expect((await request(app).get('/v1/status')).body).toMatchObject({
      upstream: 'quota',
      route: 'fallback',
      retryPrimaryAt: '2027-01-05T10:10:00.000Z',
    });

    // Ten minutes after the refusal, one message tries the first provider again.
    now = Date.parse('2027-01-05T10:10:01Z');
    await request(app).post('/v1/chat/completions').send(chat).expect(200);
    expect(urls.slice(3)).toEqual([
      'https://muse.example/v1/chat/completions',
      'https://other.example/v1/chat/completions',
    ]);
  });

  it('a refused key is named for the operator and rested too; a busy provider is not rested', async () => {
    const logs: string[] = [];
    let status = 401;
    const urls: string[] = [];
    const fetcher = ((url: string) => {
      urls.push(url);
      return Promise.resolve(
        url.startsWith('https://muse.example')
          ? new Response('{}', { status })
          : new Response('data: {"ok":true}\n\n', { status: 200 }),
      );
    }) as unknown as typeof fetch;
    const router = (log: (line: string) => void) => {
      const app = express();
      app.use(
        '/v1',
        llmRouter({
          upstream: 'https://muse.example/v1',
          apiKey: 'bad-key',
          policy: { model: 'm' },
          fetch: fetcher,
          log,
          fallback: { upstream: 'https://other.example/v1', apiKey: 'k', model: 'x' },
        }),
      );
      return app;
    };
    const app = router((line) => logs.push(line));
    await request(app).post('/v1/chat/completions').send(chat).expect(200);
    expect(logs).toEqual([expect.stringContaining("refused the site's key")]);
    expect((await request(app).get('/v1/status')).body).toMatchObject({ upstream: 'key', route: 'fallback' });

    status = 429;
    urls.length = 0;
    const busy = router(() => undefined);
    await request(busy).post('/v1/chat/completions').send(chat).expect(200);
    await request(busy).post('/v1/chat/completions').send(chat).expect(200);
    // "Busy" passes in a minute: each message still tries the first provider.
    expect(urls.filter((u) => u.startsWith('https://muse.example'))).toHaveLength(2);
    expect((await request(busy).get('/v1/status')).body).toMatchObject({
      upstream: 'busy',
      route: 'primary',
    });
  });

  it('works with only a fallback configured, and says so when both fail', async () => {
    const down = (() => Promise.resolve(new Response('{}', { status: 500 }))) as unknown as typeof fetch;
    const app = express();
    app.use(
      '/v1',
      llmRouter({
        upstream: 'https://muse.example/v1',
        apiKey: undefined,
        policy: { model: 'm' },
        fetch: down,
        fallback: { upstream: 'https://other.example/v1', apiKey: 'k', model: 'x' },
      }),
    );
    await request(app).post('/v1/chat/completions').send(chat).expect(502);
    expect((await request(app).get('/v1/status')).body).toMatchObject({
      configured: false,
      fallback: 'down',
    });
  });
});
