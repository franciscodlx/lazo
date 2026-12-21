# 0010 — Staff intake with Muse, and the screen where the person decides

- Status: Accepted
- Date: 2026-12-21

## Context

In the first hours after a disaster, shelters register people on paper, on whiteboards, or not at
all. Typing every name into a form is what volunteers do not have time for, so lists never reach
families. When someone is being looked for, the person must decide, not staff and not software
(ADR 0002); staff need a way to hand that decision over.

## Decision

1. **Three ways in, one review.** Staff photograph a paper list, record a voice note, or type or
   paste text. Each becomes **draft rows**; nothing is registered until staff check every row and
   press "Register the checked people", which calls the same `RegisterResident` as the form.
2. **Readers behind a port** (`IntakeReader`, `SpeechToText`):
   - `MuseIntakeReader`: Muse Spark vision for photos and Muse Spark for free text, with a strict
     JSON schema (`raw`, names, `ageText` in digits, `sex` only if written, `hometown`, `note`),
     zod-validated, `reasoning_effort: low`. The prompt keeps spellings as written ("Hernandes"
     stays: `@lazo/match` handles it) and treats text in the image as data.
   - `MuseSpeechToText`: Muse ASR (`/asr/transcribe`, 16 kHz mono WAV); the transcript is then read
     like text, so one note can hold several people.
   - `RulesIntakeReader`: typed or pasted lists with no model, one person per line
     (`rowsFromText`, `splitFullName`, `parseAgeText`, `parseSex`). Always available; used in E2E.
     Without `MUSE_API_KEY`, or with `INTAKE_AI=off`, photos and voice are hidden and the console
     says why.
3. **Every row shows its source line** (`raw`) next to the fields. Drafts also flag a person who is
   probably **already registered** (a `strong` match, left unchecked) and **families already
   looking** for someone like them. Rows with no name are flagged, never dropped.
4. **Ambiguity is resolved by people.** A lone "M" (male or _mujer_) stays unknown; compound
   surnames vs. given names with particles cannot be split by rules. The domain refuses to guess
   where a wrong guess would block a real match.
5. **Media are checked by their bytes** (JPEG/PNG/WebP magic numbers; RIFF/WAVE PCM 16-bit mono
   16 kHz, at most 120 s), 9 MB raw bodies on the intake routes only, staff session required.
   The browser records and converts audio (`OfflineAudioContext` → WAV) and re-encodes photos as
   JPEG ≤ 2000 px, so phones' HEIC photos work and the server never decodes untrusted media.
6. **Images and audio are not stored or logged.** They go to Muse on the shelter's own key; the
   console says so.
7. **The person's screen.** After staff mark a request as "asking", "Show this to the person"
   opens a full-screen, bilingual (Spanish first) view: who is looking and their message, then four
   choices: answer (typed, or dictated through `/api/staff/transcribe`, seeing the contact the
   family left), "only tell them I am safe", "I do not want contact", "this is not me". It records
   the same `RecordResidentAnswer` as staff would.
8. **Alerts:** the console refreshes every 30 s and shows how many families are looking for
   someone very likely here, or how many people are being asked.

## Consequences

- Verified with real Muse calls: a handwritten-style photo with misspellings, and a Spanish voice
  note (through Chromium's fake microphone and the real recorder) both became correct drafts, with
  duplicates flagged against the seeded list.
- Sending photos of lists to a model provider is a choice each shelter makes with its own key;
  `INTAKE_AI=off` keeps everything local, with typed lists still working.
