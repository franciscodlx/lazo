import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import express from 'express';
import request from 'supertest';
import { describe, expect, it } from 'vitest';
import { pageCsp, serveSite } from '../src/index.ts';

function site() {
  const dir = mkdtempSync(join(tmpdir(), 'lazo-site-'));
  mkdirSync(join(dir, 'bridge'));
  mkdirSync(join(dir, 'runtime'));
  mkdirSync(join(dir, '.well-known'));
  for (const file of [
    'index.html',
    'agent-manifest.json',
    'desk.network.json',
    'directory.json',
    'styles.css',
    'bridge/action-bridge.html',
    'runtime/sandbox-worker.js',
    '.well-known/nsdeploy.json',
  ]) {
    writeFileSync(join(dir, file), file.endsWith('.json') ? '{}' : 'x');
  }
  const app = express();
  serveSite(app, dir, { connect: ['http://localhost:7331'], frames: ['http://localhost:7331'] });
  return app;
}

describe('serveSite', () => {
  it('sends CORS on public agent files only', async () => {
    const app = site();
    for (const path of [
      '/agent-manifest.json',
      '/desk.network.json',
      '/directory.json',
      '/.well-known/nsdeploy.json',
    ]) {
      expect((await request(app).get(path).expect(200)).headers['access-control-allow-origin']).toBe('*');
    }
    expect((await request(app).get('/styles.css')).headers['access-control-allow-origin']).toBeUndefined();
    expect((await request(app).get('/')).headers['access-control-allow-origin']).toBeUndefined();
  });

  it('frames the bridge anywhere, pages only on themselves, and isolates the sandbox worker', async () => {
    const app = site();
    expect((await request(app).get('/')).headers['content-security-policy']).toContain(
      "frame-ancestors 'self'",
    );
    expect(
      (await request(app).get('/bridge/action-bridge.html')).headers['content-security-policy'],
    ).toContain('frame-ancestors *');
    expect((await request(app).get('/runtime/sandbox-worker.js')).headers['content-security-policy']).toMatch(
      /^default-src 'none'/,
    );
  });

  it('allows the partner origins it is given', () => {
    const csp = pageCsp({ connect: ['http://localhost:7331'], frames: ['http://localhost:7331'] });
    expect(csp).toContain("connect-src 'self' https: http://localhost:7331");
    expect(csp).toContain("frame-src 'self' http://localhost:7331");
    expect(pageCsp()).toContain("frame-src 'self';");
  });
});
