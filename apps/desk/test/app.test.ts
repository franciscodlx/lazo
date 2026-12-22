import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import express from 'express';
import request from 'supertest';
import { describe, expect, it } from 'vitest';
import { createDeskApp } from '../src/app.ts';

function site() {
  const dir = mkdtempSync(join(tmpdir(), 'lazo-desk-'));
  mkdirSync(join(dir, 'bridge'));
  writeFileSync(join(dir, 'index.html'), '<!doctype html>');
  writeFileSync(join(dir, 'bridge', 'action-bridge.html'), '<!doctype html>');
  return dir;
}

describe('family desk server', () => {
  it('serves the page with a CSP that lets it reach and frame the pinned places, and the directory to anyone', async () => {
    const app = createDeskApp({
      siteDir: site(),
      placeOrigins: ['http://localhost:7331'],
      directory: () => ({ protocol: 'lazo/1', name: 'T', pinnedAt: 'x', places: [], revoked: [] }),
    });
    const page = await request(app).get('/').expect(200);
    expect(page.headers['content-security-policy']).toContain(
      "connect-src 'self' https: http://localhost:7331",
    );
    expect(page.headers['content-security-policy']).toContain("frame-src 'self' http://localhost:7331");
    expect(page.headers['cross-origin-opener-policy']).toBeUndefined();
    expect(
      (await request(app).get('/directory.json').expect(200)).headers['access-control-allow-origin'],
    ).toBe('*');
    expect((await request(app).get('/healthz').expect(200)).body).toEqual({ ok: true, pinned: true });
    await request(app).get('/nothing-here').expect(404);
  });

  it('mounts the model router when given one', async () => {
    const llm = express.Router();
    llm.get('/models', (_req, res) => {
      res.json({ data: [{ id: 'muse-spark-1.3' }] });
    });
    const app = createDeskApp({
      siteDir: site(),
      placeOrigins: [],
      llm,
      trustProxy: true,
      directory: () => undefined,
    });
    expect((await request(app).get('/api/llm/v1/models').expect(200)).body).toEqual({
      data: [{ id: 'muse-spark-1.3' }],
    });
  });
});

describe('AgentFacts (ADR 0018)', () => {
  it('the desk publishes AgentFacts v1 and no MCP server', async () => {
    const { AgentFactsV1 } = await import('../../../packages/site-host/test/agentfacts-v1.ts');
    const app = createDeskApp({ siteDir: site(), placeOrigins: [], directory: () => undefined });
    const facts = (await request(app).get('/agentfacts').set('Host', 'desk.example').expect(200)).body as {
      endpoints: { static: string[] };
    };
    expect(AgentFactsV1.safeParse(facts).success).toBe(true);
    expect(facts.endpoints.static[0]).toBe('http://desk.example/lazo_desk');
    expect(facts.endpoints.static.some((e) => e.endsWith('/mcp'))).toBe(false);
  });
});
