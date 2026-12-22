import express from 'express';
import request from 'supertest';
import { describe, expect, it } from 'vitest';
import { voiceRouter, type VoiceOptions } from '../src/index.ts';

function wav(seconds: number): Buffer {
  const samples = seconds * 16_000;
  const bytes = Buffer.alloc(44 + samples * 2);
  bytes.write('RIFF', 0);
  bytes.writeUInt32LE(36 + samples * 2, 4);
  bytes.write('WAVEfmt ', 8);
  bytes.writeUInt32LE(16, 16);
  bytes.writeUInt16LE(1, 20);
  bytes.writeUInt16LE(1, 22);
  bytes.writeUInt32LE(16_000, 24);
  bytes.writeUInt32LE(32_000, 28);
  bytes.writeUInt16LE(2, 32);
  bytes.writeUInt16LE(16, 34);
  bytes.write('data', 36);
  bytes.writeUInt32LE(samples * 2, 40);
  return bytes;
}

function app(options: Partial<VoiceOptions>) {
  const server = express();
  server.use(
    '/api/voice',
    voiceRouter({
      upstream: 'https://muse.example/v1',
      apiKey: 'k',
      model: 'muse-voice-transcribe-1.0',
      ...options,
    }),
  );
  return server;
}
const post = (server: express.Express, body: Buffer, type = 'audio/wav') =>
  request(server).post('/api/voice/transcribe').set('Content-Type', type).send(body);

describe('voiceRouter', () => {
  it('forwards a short WAV to Muse and returns the text', async () => {
    let url = '';
    const fake = ((u: string) => {
      url = u;
      return Promise.resolve(new Response(JSON.stringify({ transcript: '  Busco a mi abuela Lupe  ' })));
    }) as unknown as typeof fetch;
    const res = await post(app({ fetch: fake }), wav(2)).expect(200);
    expect(res.body).toEqual({ text: 'Busco a mi abuela Lupe' });
    expect(url).toBe('https://muse.example/v1/asr/transcribe');
    expect(
      (
        await request(app({ fetch: fake }))
          .get('/api/voice')
          .expect(200)
      ).body,
    ).toEqual({ transcribe: true, maxSeconds: 30 });
  });

  it('is off without a key, and refuses bad, long or wrong-typed audio', async () => {
    const never = (() => Promise.reject(new Error('no'))) as unknown as typeof fetch;
    expect((await request(app({ apiKey: undefined })).get('/api/voice')).body.transcribe).toBe(false);
    await post(app({ apiKey: undefined, fetch: never }), wav(1)).expect(503);
    await post(app({ fetch: never }), Buffer.from('RIFFnope')).expect(400);
    await post(app({ fetch: never }), wav(40)).expect(413);
    await post(app({ fetch: never }), Buffer.from('x'), 'text/plain').expect(400);
  });

  it('limits each visitor and the whole site, and hides provider failures', async () => {
    let t = Date.UTC(2027, 0, 5);
    const ok = (() =>
      Promise.resolve(new Response(JSON.stringify({ transcript: 'hola' })))) as unknown as typeof fetch;
    const server = app({ fetch: ok, perMinute: 1, perDay: 2, now: () => t });
    await post(server, wav(1)).expect(200);
    expect((await post(server, wav(1)).expect(429)).text).toMatch(/Wait a minute/);
    t += 60_000;
    await post(server, wav(1)).expect(200);
    t += 60_000;
    expect((await post(server, wav(1)).expect(429)).text).toMatch(/allowance/);

    const down = (() =>
      Promise.resolve(new Response('key k leaked', { status: 500 }))) as unknown as typeof fetch;
    expect((await post(app({ fetch: down }), wav(1)).expect(502)).text).not.toContain('leaked');
    const broken = (() => Promise.reject(new Error('x'))) as unknown as typeof fetch;
    await post(app({ fetch: broken }), wav(1)).expect(502);
    const odd = (() => Promise.resolve(new Response(JSON.stringify({ nope: 1 })))) as unknown as typeof fetch;
    expect((await post(app({ fetch: odd }), wav(1)).expect(200)).body).toEqual({ text: '' });
  });
});
