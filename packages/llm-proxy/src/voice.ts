import { classifyFailure } from './upstream.ts';
import express from 'express';
import { speechWavSeconds } from '@lazo/protocol';

export interface VoiceOptions {
  readonly upstream: string;
  /** The site's key. Undefined turns voice off: GET / says so and POST answers 503. */
  readonly apiKey: string | undefined;
  readonly model: string;
  /** Longest clip a visitor may send. */
  readonly maxSeconds?: number;
  readonly perMinute?: number;
  readonly perDay?: number;
  readonly fetch?: typeof fetch;
  readonly now?: () => number;
  /**
   * A second provider's OpenAI-compatible `/audio/transcriptions` (Otari's qwen3-asr, ADR 0021),
   * tried once when Muse refuses or fails.
   */
  readonly fallback?:
    { readonly upstream: string; readonly apiKey: string; readonly model: string } | undefined;
}

/**
 * Speak instead of typing, paid by the site (ADR 0012): a family who cannot type, or cannot type
 * fast, records up to 30 s; the browser converts it to 16 kHz WAV; this forwards it to Muse's
 * speech recognition and returns the text, which the family reviews before sending. Audio is not
 * stored or logged.
 */
export function voiceRouter(options: VoiceOptions): express.Router {
  const send = options.fetch ?? fetch;
  const now = options.now ?? Date.now;
  const maxSeconds = options.maxSeconds ?? 30;
  const perMinute = options.perMinute ?? 6;
  const perDay = options.perDay ?? 500;
  const minutes = new Map<string, { start: number; count: number }>();
  let day = { key: '', count: 0 };
  const primary = options.apiKey !== undefined && options.apiKey.length > 0;
  const on = primary || options.fallback !== undefined;

  const router = express.Router();
  router.get('/', (_req, res) => {
    res.json({ transcribe: on, maxSeconds });
  });
  router.post(
    '/transcribe',
    express.raw({ type: ['audio/wav', 'audio/x-wav'], limit: '2mb' }),
    async (req, res) => {
      const refuse = (status: number, text: string) => {
        res.status(status).type('text/plain').send(text);
      };
      if (!on) {
        refuse(503, 'Voice input is off on this site. Please type instead.');
        return;
      }
      const t = now();
      const visitor = req.ip ?? 'unknown';
      const window = minutes.get(visitor);
      if (window === undefined || t - window.start >= 60_000) minutes.set(visitor, { start: t, count: 1 });
      else if (++window.count > perMinute) {
        refuse(429, 'Too many voice messages from this connection. Wait a minute, or type instead.');
        return;
      }
      if (minutes.size > 10_000) minutes.clear();
      const today = new Date(t).toISOString().slice(0, 10);
      if (day.key !== today) day = { key: today, count: 0 };
      if (++day.count > perDay) {
        refuse(429, "Today's voice allowance on this site is used up. Please type instead.");
        return;
      }
      const wav = Buffer.isBuffer(req.body) ? new Uint8Array(req.body) : new Uint8Array();
      const seconds = speechWavSeconds(wav);
      if (seconds === undefined) {
        refuse(400, 'That recording could not be used.');
        return;
      }
      if (seconds > maxSeconds + 1) {
        refuse(413, `Keep it under ${maxSeconds} seconds.`);
        return;
      }
      // Muse first; a second provider once if Muse refuses or fails (ADR 0021).
      let failure: Awaited<ReturnType<typeof classifyFailure>> = 'down';
      if (primary) {
        const form = new FormData();
        const request = {
          mode: 'PUSH_TO_TALK',
          model: options.model,
          audioEncoding: 'WAV',
          languageBias: ['Spanish', 'English'],
        };
        form.append('request', new Blob([JSON.stringify(request)], { type: 'application/json' }));
        form.append('audio', new File([wav], 'voice.wav', { type: 'audio/wav' }));
        try {
          const upstream = await send(`${options.upstream.replace(/\/$/, '')}/asr/transcribe`, {
            method: 'POST',
            headers: { Authorization: `Bearer ${options.apiKey}`, Accept: 'application/json' },
            body: form,
            signal: AbortSignal.timeout(45_000),
          });
          if (upstream.ok) {
            const body = (await upstream.json()) as { transcript?: unknown };
            res.json({ text: typeof body.transcript === 'string' ? body.transcript.trim() : '' });
            return;
          }
          failure = await classifyFailure(upstream);
        } catch {
          failure = 'down';
        }
      }
      const fb = options.fallback;
      if (fb !== undefined) {
        const form = new FormData();
        form.append('model', fb.model);
        form.append('file', new File([wav], 'voice.wav', { type: 'audio/wav' }));
        try {
          const second = await send(`${fb.upstream.replace(/\/$/, '')}/audio/transcriptions`, {
            method: 'POST',
            headers: { Authorization: `Bearer ${fb.apiKey}`, Accept: 'application/json' },
            body: form,
            signal: AbortSignal.timeout(45_000),
          });
          if (second.ok) {
            const body = (await second.json()) as { text?: unknown };
            res.json({ text: typeof body.text === 'string' ? body.text.trim() : '' });
            return;
          }
        } catch {
          // Both failed: say so below.
        }
      }
      if (failure === 'quota') {
        refuse(503, "This site's voice allowance is used up for now. Please type instead.");
        return;
      }
      refuse(502, 'The voice service did not answer. Please try again, or type instead.');
    },
  );
  return router;
}
