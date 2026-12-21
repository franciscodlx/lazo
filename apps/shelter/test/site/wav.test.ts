import { describe, expect, it } from 'vitest';
import { encodeWav } from '../../site/src/lib/wav.ts';
import { speechWavSeconds } from '../../src/domain/media.ts';

describe('encodeWav (browser recorder → server check)', () => {
  it('writes WAV the server accepts and measures', () => {
    const wav = encodeWav(new Float32Array(16_000 * 3).fill(0.25), 16_000);
    expect(speechWavSeconds(wav)).toBe(3);
  });

  it('clips samples to the 16-bit range', () => {
    const wav = encodeWav(new Float32Array([2, -2]), 16_000);
    const view = new DataView(wav.buffer);
    expect([view.getInt16(44, true), view.getInt16(46, true)]).toEqual([32767, -32768]);
  });
});
