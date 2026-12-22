import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import express from 'express';
import request from 'supertest';
import { describe, expect, it } from 'vitest';
import { createPortalApp } from '../src/app.ts';
import { connectOrigins, loadConfig, productionProblems, type PortalConfig } from '../src/config.ts';

function site() {
  const dir = mkdtempSync(join(tmpdir(), 'lazo-portal-'));
  mkdirSync(join(dir, 'bridge'));
  writeFileSync(join(dir, 'index.html'), '<!doctype html>');
  writeFileSync(join(dir, 'agent-manifest.json'), '{}');
  writeFileSync(join(dir, 'bridge', 'action-bridge.html'), '<!doctype html>');
  return dir;
}

const config: PortalConfig = {
  name: 'Ayuda',
  desk: { origin: 'https://desk.example', network: 'lazo_desk' },
  places: [{ origin: 'https://norte.example/', network: 'albergue_norte', name: 'Norte' }],
};

describe('portal server', () => {
  it('lets the page reach the desk and the approved places, and nothing keeps window.opener from working', async () => {
    const app = createPortalApp({ siteDir: site(), origins: connectOrigins(config) });
    const page = await request(app).get('/').expect(200);
    expect(page.headers['content-security-policy']).toContain(
      "connect-src 'self' https: https://desk.example https://norte.example",
    );
    expect(page.headers['content-security-policy']).toContain("frame-ancestors 'self'");
    expect(page.headers['cross-origin-opener-policy']).toBeUndefined();
    const bridge = await request(app).get('/bridge/action-bridge.html').expect(200);
    expect(bridge.headers['content-security-policy']).toContain('frame-ancestors *');
    const manifest = await request(app).get('/agent-manifest.json').expect(200);
    expect(manifest.headers['access-control-allow-origin']).toBe('*');
    expect((await request(app).get('/healthz').expect(200)).body).toEqual({ ok: true });
    await request(app).get('/api/anything').expect(404);
  });

  it('mounts the model and voice routers when given them', async () => {
    const llm = express.Router();
    llm.get('/models', (_req, res) => {
      res.json({ data: [] });
    });
    const voice = express.Router();
    voice.get('/', (_req, res) => {
      res.json({ transcribe: true });
    });
    const app = createPortalApp({ siteDir: site(), origins: [], llm, voice, trustProxy: true });
    await request(app).get('/api/llm/v1/models').expect(200);
    await request(app).get('/api/voice').expect(200);
  });
});

describe('portal config', () => {
  it('reads every shipped config', () => {
    for (const name of ['local', 'e2e', 'production'])
      expect(loadConfig(join(import.meta.dirname, '..', 'sites', `${name}.json`)).places).toHaveLength(3);
  });

  it('refuses production without https or the proxy setting', () => {
    const local = { ...config, desk: { origin: 'http://localhost:7330', network: 'lazo_desk' } };
    expect(productionProblems({ NODE_ENV: 'production' }, local)).toHaveLength(2);
    expect(productionProblems({ NODE_ENV: 'production', TRUST_PROXY: '1' }, config)).toEqual([]);
    expect(productionProblems({}, local)).toEqual([]);
  });
});

describe('AgentFacts (ADR 0018)', () => {
  it('the portal publishes AgentFacts v1', async () => {
    const { AgentFactsV1 } = await import('../../../packages/site-host/test/agentfacts-v1.ts');
    const app = createPortalApp({ siteDir: site(), origins: [] });
    const facts = (await request(app).get('/.well-known/agentfacts.json').expect(200)).body as unknown;
    expect(AgentFactsV1.safeParse(facts).success).toBe(true);
  });
});
