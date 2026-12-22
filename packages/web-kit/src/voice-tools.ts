import { el } from './dom.ts';
import { lang, tr } from './i18n.ts';
import { startRecording, type Recording } from './recorder.ts';

/**
 * Voice for families (ADR 0012), next to the chat:
 * - "Speak instead of typing": records up to the site's limit, the site transcribes it (Muse), and
 *   the text lands in the chat box for the family to check before sending. Shown only when the
 *   site has transcription on.
 * - "Read the answer aloud": the browser's own speech synthesis, on this device; nothing is sent.
 */
export async function mountVoiceTools(): Promise<void> {
  const box = document.querySelector<HTMLElement>('[data-voice-tools]');
  if (box === null) return;
  let caps = { transcribe: false, maxSeconds: 30 };
  try {
    const response = await fetch('/api/voice', { credentials: 'same-origin' });
    if (response.ok) caps = (await response.json()) as typeof caps;
  } catch {
    // voice input stays hidden
  }
  const status = el('p', { class: 'muted', role: 'status', 'aria-live': 'polite' });
  const speak = el('button', { type: 'button', class: 'secondary', 'aria-pressed': 'false' });
  const read = el('button', { type: 'button', class: 'secondary' });
  const label = () => {
    speak.textContent =
      speak.getAttribute('aria-pressed') === 'true'
        ? tr('■ Stop and use it', '■ Detener y usar')
        : tr('🎙 Speak instead of typing', '🎙 Habla en vez de escribir');
    read.textContent = tr('🔊 Read the answer aloud', '🔊 Leer la respuesta en voz alta');
  };
  label();
  document.addEventListener('lazo:lang', label);

  let recording: Recording | undefined;
  const finish = async () => {
    const current = recording;
    if (current === undefined) return;
    recording = undefined;
    speak.setAttribute('aria-pressed', 'false');
    label();
    status.textContent = tr('Writing down what you said…', 'Escribiendo lo que dijiste…');
    try {
      const wav = await current.stop();
      const response = await fetch('/api/voice/transcribe', {
        method: 'POST',
        headers: { 'Content-Type': 'audio/wav' },
        body: new Blob([new Uint8Array(wav)], { type: 'audio/wav' }),
        credentials: 'same-origin',
      });
      if (!response.ok) {
        status.textContent = await response.text();
        return;
      }
      const { text } = (await response.json()) as { text: string };
      const input = document.querySelector<HTMLTextAreaElement | HTMLInputElement>('#ns-input');
      if (text.length === 0 || input === null) {
        status.textContent = tr(
          'Nothing was heard. Try again, closer to the microphone.',
          'No se oyó nada. Inténtalo otra vez, más cerca del micrófono.',
        );
        return;
      }
      input.value = [input.value.trim(), text].filter((part) => part.length > 0).join(' ');
      input.dispatchEvent(new Event('input', { bubbles: true }));
      input.focus();
      status.textContent = tr(
        'Check the text in the chat box, then send it.',
        'Revisa el texto en el chat y luego envíalo.',
      );
    } catch {
      status.textContent = tr('That did not work. Please type instead.', 'No funcionó. Por favor escribe.');
    }
  };
  speak.addEventListener('click', () => {
    if (recording !== undefined) {
      void finish();
      return;
    }
    void startRecording(() => void finish(), caps.maxSeconds).then(
      (started) => {
        recording = started;
        speak.setAttribute('aria-pressed', 'true');
        label();
        status.textContent = tr(
          `Listening… up to ${caps.maxSeconds} seconds.`,
          `Escuchando… hasta ${caps.maxSeconds} segundos.`,
        );
      },
      () => {
        status.textContent = tr(
          'The microphone is not available. Please type instead.',
          'El micrófono no está disponible. Por favor escribe.',
        );
      },
    );
  });

  read.addEventListener('click', () => {
    const answers = document.querySelectorAll('#ns-msgs .ns-msg.bot');
    const text = answers[answers.length - 1]?.textContent.trim() ?? '';
    if (text.length === 0) return;
    speechSynthesis.cancel();
    const utterance = new SpeechSynthesisUtterance(text);
    utterance.lang = lang() === 'es' ? 'es-MX' : 'en-US';
    speechSynthesis.speak(utterance);
  });

  const tools: HTMLElement[] = [];
  if (caps.transcribe && typeof MediaRecorder !== 'undefined') tools.push(speak);
  if (typeof speechSynthesis !== 'undefined') tools.push(read);
  if (tools.length > 0) box.replaceChildren(...tools, status);
}
