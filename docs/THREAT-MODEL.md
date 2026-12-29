# Threat model

Lazo holds the most sensitive kind of list there is: where vulnerable people are after a disaster.
This document names who might misuse it, what they could try, and what stops them, with the test
or decision that backs each answer. Residual risks are listed, not hidden.

## Assets

| Asset                 | Where it lives                                               | Why it matters                                         |
| --------------------- | ------------------------------------------------------------ | ------------------------------------------------------ |
| Who is at a place     | Each place's SQLite file, never anywhere else                | Abusers, traffickers and extortionists look for people |
| Families' contacts    | The place that received the request, typed in its own window | Extortion targets                                      |
| Tracing codes         | The family's browser and the place                           | Read a request's state and reply                       |
| A place's signing key | `key.json` on the place's server (mode 600)                  | Lets someone answer as the place                       |
| Staff passcode        | The place's `passcodes/<place>.env` on the server            | Opens the console                                      |
| The pinned directory  | The desk (`/directory.json`)                                 | Decides which keys families trust                      |

## Who

- **Searcher with bad intent** (abuser, trafficker): wants to know if a person is at a place.
- **Extortionist**: wants names to call families with "we have your mother, send money".
- **Impostor site**: copies a place's page or answers as the place.
- **Someone with a stolen laptop or key**: holds a place's key or database file.
- **A volunteer who went rogue**: has the passcode.
- **A prompt injector**: hides instructions in text a model reads (a list photo, a partner reply).
- **A noisy neighbour**: floods a place or burns the site's model budget.

## Threats and answers

| #   | Threat                                                                                      | Answer                                                                                                                                                                                                       | Backed by                                                                           |
| --- | ------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | ----------------------------------------------------------------------------------- |
| T1  | A searcher learns someone is at a place                                                     | A place never says "here": no names, no beds, coarse states; _ask me first_ looks exactly like "nobody here"; children are never disclosed; ≤ 2 opaque references that expire in 24 h; vague queries refused | ADR 0002, `disclosure` and `check-person` tests                                     |
| T2  | Enumerating a list by trying names                                                          | Per-connection limits on checks (30/min), specificity rule, no partial-name search                                                                                                                           | `rate-limit`, `assessQuery` tests                                                   |
| T3  | Extortion: a call claiming to hold someone                                                  | Answers are signed and checked in the browser against pinned keys; every surface says shelters never ask for money; family contacts never pass through a model                                               | ADR 0004, 0006, `checkAnswer` tests                                                 |
| T4  | An impostor site answers as a place                                                         | Signature, place id and question digest must all match the pinned key                                                                                                                                        | `verify.test.ts` (wrong_key, wrong_place, wrong_question)                           |
| T5  | A replayed answer from another search                                                       | The answer carries the digest of the question it answers                                                                                                                                                     | `wrong_question` test                                                               |
| T6  | A lost or stolen key                                                                        | Revocation in the directory refuses everything it signs and everything reached through it; the new key is pinned on purpose                                                                                  | ADR 0014, `succession.test.ts`, `revoke` tests                                      |
| T7  | A thief rotates the stolen key to their own                                                 | A rotation is trusted only from a non-revoked key, and is read from the place's own origin (TLS)                                                                                                             | ADR 0014                                                                            |
| T8  | A rogue volunteer edits or deletes records, then covers it up                               | Every change is chained; a rewrite breaks every later hash; the head is published signed                                                                                                                     | ADR 0014, `trust-domain` and HTTP tests                                             |
| T9  | Lists outlive the emergency                                                                 | Retention deletes who left and finished requests after 90 days; closing deletes everything after 14                                                                                                          | ADR 0014, retention tests                                                           |
| T10 | Prompt injection in a list photo or a partner reply                                         | Models only draft rows; registering is a staff action, row by row; partner replies are data; private context (`sly_data`) never reaches a model                                                              | ADR 0006, 0010                                                                      |
| T11 | Cross-site scripting or a third-party script stealing keys                                  | Strict CSP with Trusted Types, no third-party scripts, DOM built without HTML parsing                                                                                                                        | ADR 0007, `pageCsp`, container smoke                                                |
| T12 | Cross-site requests to the staff API                                                        | Same-origin check, `SameSite=Strict` cookie scoped to `/api/staff`, JSON only                                                                                                                                | HTTP tests ("refuses cross-origin staff calls")                                     |
| T13 | Burning the site's model budget                                                             | Pinned model, low effort, token cap, per-visitor and daily limits; refusals are plain text                                                                                                                   | ADR 0008, `proxy.test.ts`                                                           |
| T14 | One visitor crashing a server                                                               | Streams use `pipeline`; audit writes cannot throw out of a response                                                                                                                                          | ADR 0013, 0014 regression tests                                                     |
| T15 | A weak passcode in production                                                               | The server refuses to start with fewer than 16 characters                                                                                                                                                    | `productionProblems` tests, container smoke                                         |
| T16 | The AI account runs out (spend limit) and the assistant stops, during judging or a disaster | The refusal is named and logged; `/status` and the deploy warn; Otari takes over chat, staff photos and voice, and visitor voice, and a spent primary rests 10 min; every form works without AI              | ADR 0017, ADR 0021, `proxy.test.ts`, `voice.test.ts`, live Stage 1 with Muse broken |
| T17 | Someone texts a place pretending to be its SMS provider, or walks through codes by text     | Inbound texts need a valid Twilio signature (constant-time compare); 10 texts an hour per number; codes have 40 random bits                                                                                  | ADR 0020, `sms.test.ts`, `sms-http.test.ts`                                         |
| T18 | A family mistypes its phone, and a stranger gets the "news" text                            | The text says only that there is news and the code; it never carries the reply or the state. Numbers are deleted once sent                                                                                   | ADR 0020, `sms.test.ts`                                                             |
| T19 | Someone uses the published judges' demo passcode to break the demo or spend AI credit       | Demo sessions get `403` for correcting people, presence, facts, closing and every AI intake; they last 2 hours; every change is in the hash chain; off unless `STAFF_DEMO_PASSCODE` is set                   | ADR 0022, `http.test.ts`, `e2e/demo-access.spec.ts`                                 |

## Residual risks

- **Whoever runs a place's server can read its list.** That is the point of federation (no one else
  can), but a place must be run by people the community trusts.
- **A database copied whole** is readable until retention deletes it; disks are not encrypted by Lazo.
- **The change log** proves rewriting only against a copy of an earlier signed head kept elsewhere.
- **Shared passcode per place**: the log tells sessions apart, not people. Per-person accounts are next.
- **Viewing** the list is not logged, only changes.
- **Metadata**: a place learns which names were searched for (it must, to answer); it keeps no log of
  searches.
- **The desk operator** decides which places are trusted; a malicious directory could pin an impostor.
  Families can compare fingerprints on each place's own page.
