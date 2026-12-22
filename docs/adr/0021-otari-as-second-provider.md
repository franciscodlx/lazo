# 0021 — Otari as the second provider, measured

- Status: Accepted
- Date: 2026-12-22

## Context

On 2026-12-21 the Muse account hit its monthly spend limit, and every site's assistant stopped. So
did the judges' Stage 1 check, which makes one real model request through the site's own router
(ADR 0017). ADR 0017 added an optional fallback provider but did not configure or measure one. Staff
intake (photos and voice) and visitor dictation had no fallback at all.

## Decision

1. **Otari is the second provider** for everything that calls a model. It is the challenge's LLM
   router, OpenAI-compatible, with open CORS. All settings live in `LLM_FALLBACK_*`.
   - Chat (desk, places, portal): `LLM_FALLBACK_MODEL`, `alibaba/qwen3.8-flash`. It streams tool
     calls and answered the check's request in about 3 s.
   - Staff photos: `alibaba/qwen3-vl-30b-a3b-instruct` (`LLM_FALLBACK_VISION_MODEL`).
   - Typed lists and transcripts: `alibaba/qwen3-235b-a22b-instruct-2507` (`LLM_FALLBACK_TEXT_MODEL`).
   - Voice, staff and visitors: `alibaba/qwen3-asr-1.7b` (`LLM_FALLBACK_TRANSCRIBE_MODEL`) through
     `/audio/transcriptions`.

   The intake defaults apply only when the router is Otari's host. Another router uses its chat
   model, and no voice unless it is told which model.

2. **A spent or refused primary rests.** A 402, a 429 that names quota or billing, or a 401/403 (a
   rejected key, now its own state `key`) marks Muse as resting for 10 minutes. While it rests,
   messages go straight to Otari and pay no refusal first. After that, one message tries Muse again.
   A plain 429 ("busy") does not rest it, because it passes in a minute. The log names a rejected
   key once every 10 minutes. `/status` shows `route` and `retryPrimaryAt`, and each answer carries
   `X-Lazo-Model-Route: primary|fallback`, never a key or an account.
3. **Intake falls back at the port.** `FallbackIntakeReader` and `FallbackSpeechToText` try the
   second provider only on `IntakeUnavailableError` (an outage or a bad shape). A bug still surfaces.
   The visitor voice router does the same.
4. **Measured before it is trusted.** Otari runs through the same intake evals (ADR 0016) with the
   same floors as Muse, not looser ones. Choosing the models took six runs (docs/EVALS.md). The
   recorded run: 100 % of rows found, none invented, 96.4 % of fields right, for about US$0.002 a
   run. Otari reports the cost per call in `usage.cost_usd`, and the evals add it up. Muse is still
   better: 99.5 % of fields.
5. **Code decides the shape of a name for every reader.** When a reader leaves the surname empty,
   the rules' `splitFullName` splits the name. "Doña", "Don" and "Niño" move to the note.
   Double-escaped accents ("L\u00f3pez") are undone. Each came from an Otari run, and each has a test.

## Consequences

- With Muse's key broken on purpose, a place answered chat, visitor voice, a staff photo (6 rows in
  8 s) and a voice note through Otari. The judges' Stage 1 check gave PASS, reporting "a reply from
  the model alibaba/qwen3.8-flash".
- The judges' check uses `CONFORMANCE_OTARI_API_KEY` only for sites that name no router. Ours names
  one, so what keeps Stage 1 green during judging is this fallback on the server.
- Cost: Otari is used only while Muse fails. At current prices a chat turn costs a fraction of a
  cent.
- Otari is noisier than Muse on intake. Staff always check each draft row against the raw line
  (ADR 0010), so a weaker reading is still better than no reading during an outage.
