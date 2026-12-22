# 0012 — Field-ready: two languages, voice for families, a console that works offline

- Status: Accepted
- Date: 2026-12-21

## Context

Lazo's first users are in Mexico: families who may not read English, may not type easily (older
people, low literacy, a cracked phone), and volunteers in shelters where the network fails first.
Judges read English.

## Decision

1. **Spanish and English everywhere we own** (public pages, staff console, explanations, the
   person's screen), chosen from the visitor's choice, then the browser (`pickLang`), with a
   toggle in the header. Words sit next to their use: `data-es` attributes in HTML, `tr(en, es)` in
   code; no separate catalogue to drift. Pages re-render on `lazo:lang`. The match explanations an
   agent repeats come in the page's language. The reference runtime's own chat chrome stays as it
   ships (we do not fork it); the agents answer in the visitor's language.
2. **Speak instead of typing** (desk and places): the browser records up to 30 s and converts it
   to 16 kHz WAV (`@lazo/web-kit` recorder); `/api/voice/transcribe` (`@lazo/llm-proxy`
   `voiceRouter`) forwards it to Muse speech recognition, paid by the site, with 6 clips a minute
   per visitor and a daily cap; the text lands in the chat box for the family to check and send.
   Audio is not stored or logged; the button exists only when the site has a key.
3. **Read the answer aloud** with the browser's own speech synthesis: nothing leaves the device.
4. **The staff console works offline**: a service worker caches the console and exactly the files
   it imports (from esbuild's metafile), never the API, agent files, runtime or other origins;
   registrations made with no connection wait in IndexedDB with a device `clientId` and are sent
   when the connection returns. The server registers a `clientId` once (idempotent), so a re-sent
   queue never duplicates a person. Offline, typed lists are read on the device with the same rules
   (`rowsFromText`); the console opens if this device had a session, and the server still checks
   the session when the queue is sent. Installable (`staff.webmanifest`).
5. Under Trusted Types, the worker is registered with the runtime's single allowed policy
   (`trustedScriptUrl`, imported by the runtime's own URL).

## Consequences

- Found on the way: the single-person form never read its findability radios (always "ask
  first"); fixed and covered.
- A device lost with queued registrations loses them: they live only there until sent. The banner
  says how many wait.
