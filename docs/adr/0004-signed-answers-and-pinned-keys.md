# 0004 — Signed answers and pinned shelter keys

- Status: Accepted
- Date: 2026-12-21

## Context

After disasters, extortionists call families claiming to hold or shelter their relatives. On an
open web anyone can publish a page that looks like a shelter. A family's agent must be able to
tell that an answer really comes from the shelter it claims to come from.

## Decision

- Each shelter has an **Ed25519 key pair**. It publishes the public key and its identity at
  `/.well-known/lazo-shelter.json`.
- **Every answer is signed**: check results and tracing statuses travel as
  `{ payload, keyId, signature }` over the canonical JSON of the payload.
- The family desk keeps a **directory with pinned key fingerprints**. An answer is accepted only
  if it verifies against the key pinned for that shelter; the key named in an envelope is never
  trusted by itself.
- Answers echo a **digest of the query**, so a family can tell which question an answer is for.
- Only WebCrypto is used, so the same code signs on the server and verifies in the browser.
- Lazo pages say plainly, everywhere: _real shelters never ask for money_.

## Consequences

- A directory is a trust anchor; anyone can run one, and a family can add a shelter by hand
  after checking its fingerprint (for example, read aloud by phone or printed on a poster).
- Key rotation needs a signed hand-over; out of scope for the hackathon, noted as future work.
