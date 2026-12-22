import { encodeWav } from './wav.ts';

export const SPEECH_RATE = 16_000;
export const MAX_SECONDS = 120;

export interface Recording {
  /** Stops and returns 16 kHz mono WAV. */
  stop(): Promise<Uint8Array>;
  cancel(): void;
}

/** Records from the microphone; converts in the browser, so the server never decodes audio. */
export async function startRecording(onLimit: () => void, maxSeconds = MAX_SECONDS): Promise<Recording> {
  const stream = await navigator.mediaDevices.getUserMedia({
    audio: { channelCount: 1, echoCancellation: true, noiseSuppression: true },
  });
  const recorder = new MediaRecorder(stream);
  const chunks: Blob[] = [];
  recorder.addEventListener('dataavailable', (event) => {
    chunks.push(event.data);
  });
  const limit = setTimeout(onLimit, maxSeconds * 1000);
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
          void toSpeechWav(new Blob(chunks, { type: recorder.mimeType }), maxSeconds).then(resolve, reject);
        });
        recorder.stop();
      }),
    cancel: () => {
      release();
      if (recorder.state !== 'inactive') recorder.stop();
    },
  };
}

async function toSpeechWav(blob: Blob, maxSeconds: number): Promise<Uint8Array> {
  const decoded = await new AudioContext().decodeAudioData(await blob.arrayBuffer());
  const seconds = Math.min(decoded.duration, maxSeconds);
  const offline = new OfflineAudioContext(1, Math.ceil(seconds * SPEECH_RATE), SPEECH_RATE);
  const source = offline.createBufferSource();
  source.buffer = decoded;
  source.connect(offline.destination);
  source.start();
  const rendered = await offline.startRendering();
  return encodeWav(rendered.getChannelData(0), SPEECH_RATE);
}
