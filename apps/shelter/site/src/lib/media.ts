import { encodeWav } from './wav.ts';

export const SPEECH_RATE = 16_000;
export const MAX_SECONDS = 120;

export interface Recording {
  /** Stops and returns 16 kHz mono WAV. */
  stop(): Promise<Uint8Array>;
  cancel(): void;
}

/** Records from the microphone; converts in the browser, so the server never decodes audio. */
export async function startRecording(onLimit: () => void): Promise<Recording> {
  const stream = await navigator.mediaDevices.getUserMedia({
    audio: { channelCount: 1, echoCancellation: true, noiseSuppression: true },
  });
  const recorder = new MediaRecorder(stream);
  const chunks: Blob[] = [];
  recorder.addEventListener('dataavailable', (event) => {
    chunks.push(event.data);
  });
  const limit = setTimeout(onLimit, MAX_SECONDS * 1000);
  const release = () => {
    clearTimeout(limit);
    for (const track of stream.getTracks()) track.stop();
  };
  recorder.start();
  return {
    stop: () =>
      new Promise<Uint8Array>((resolve, reject) => {
        recorder.addEventListener('stop', () => {
          release();
          void toSpeechWav(new Blob(chunks, { type: recorder.mimeType })).then(resolve, reject);
        });
        recorder.stop();
      }),
    cancel: () => {
      release();
      if (recorder.state !== 'inactive') recorder.stop();
    },
  };
}

async function toSpeechWav(blob: Blob): Promise<Uint8Array> {
  const decoded = await new AudioContext().decodeAudioData(await blob.arrayBuffer());
  const seconds = Math.min(decoded.duration, MAX_SECONDS);
  const offline = new OfflineAudioContext(1, Math.ceil(seconds * SPEECH_RATE), SPEECH_RATE);
  const source = offline.createBufferSource();
  source.buffer = decoded;
  source.connect(offline.destination);
  source.start();
  const rendered = await offline.startRendering();
  return encodeWav(rendered.getChannelData(0), SPEECH_RATE);
}

/**
 * Re-encodes a photo as JPEG, at most 2000 px wide or tall: phone photos (HEIC included, where the
 * browser can show them) upload faster and the model reads them as well.
 */
export async function photoToJpeg(file: File): Promise<Blob> {
  const bitmap = await createImageBitmap(file);
  const scale = Math.min(1, 2000 / Math.max(bitmap.width, bitmap.height));
  const canvas = document.createElement('canvas');
  canvas.width = Math.round(bitmap.width * scale);
  canvas.height = Math.round(bitmap.height * scale);
  canvas.getContext('2d')?.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
  return new Promise((resolve, reject) => {
    canvas.toBlob(
      (blob) => {
        if (blob === null) reject(new Error('Could not read the photo'));
        else resolve(blob);
      },
      'image/jpeg',
      0.85,
    );
  });
}
