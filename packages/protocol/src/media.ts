/**
 * The audio Lazo sites accept for transcription: WAV, PCM 16-bit, mono, 16 kHz (what Muse's speech
 * recognition takes). Browsers record and convert it themselves (@lazo/web-kit `startRecording`);
 * servers only check and measure it, never decode untrusted media.
 */
export function speechWavSeconds(bytes: Uint8Array): number | undefined {
  if (bytes.length < 44 || ascii(bytes, 0, 4) !== 'RIFF' || ascii(bytes, 8, 4) !== 'WAVE') return undefined;
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  let offset = 12;
  let format: { channels: number; rate: number; bits: number; pcm: boolean } | undefined;
  while (offset + 8 <= bytes.length) {
    const id = ascii(bytes, offset, 4);
    const size = view.getUint32(offset + 4, true);
    if (id === 'fmt ' && offset + 24 <= bytes.length) {
      format = {
        pcm: view.getUint16(offset + 8, true) === 1,
        channels: view.getUint16(offset + 10, true),
        rate: view.getUint32(offset + 12, true),
        bits: view.getUint16(offset + 22, true),
      };
    } else if (id === 'data') {
      if (
        format === undefined ||
        !format.pcm ||
        format.channels !== 1 ||
        format.rate !== 16_000 ||
        format.bits !== 16
      )
        return undefined;
      return Math.min(size, bytes.length - offset - 8) / (16_000 * 2);
    }
    offset += 8 + size + (size % 2);
  }
  return undefined;
}

function ascii(bytes: Uint8Array, start: number, length: number): string {
  return String.fromCharCode(...bytes.subarray(start, start + length));
}
