# 0014 — Long-term trust: key rotation and revocation, data that expires, a change log that shows tampering

- Status: Accepted
- Date: 2026-12-22

## Context

ADR 0004 made every answer signed and every key pinned. That holds on day one. An emergency lasts
weeks; a shelter's laptop gets lost; a volunteer leaves with the passcode; lists of vulnerable people
outlive the emergency on someone's disk. A family-tracing tool is judged by what happens then.

## Decision

1. **Signed key rotation** (`@lazo/protocol` `succeed`, `followSuccession`). A place that changes its
   key publishes, in `/.well-known/lazo-shelter.json` `succession`, a statement signed by the old key
   naming the new one (`lazo/key-succession`: place id, from, to, new public key, date). A desk that
   pinned the old key follows the chain, verifying each link and that each new key id is the
   fingerprint of the key it names, up to 20 hops. Families notice nothing; nobody re-pins.
   `pnpm --filter @lazo/shelter rotate-key` writes the statement before the new key (a crash leaves the
   old key in use), replaces `key.json` atomically (mode 600) and does not keep the old private key.
2. **Revocation** (`@lazo/desk revoke`). The pinned directory lists `revoked` keys with place, reason
   and date. `checkAnswer` refuses anything signed by a revoked key, and any key reached only through
   one. A stolen key is revoked, not rotated: a thief holding the key could publish a rotation too, so
   the place's new key is pinned again on purpose. Rotation is for routine change; revocation for loss.
3. **Data expires** (`domain/retention.ts`). Hourly and at start, a place deletes people who left or
   were transferred and finished requests `RETENTION_DAYS` (90) after their last change, with their
   device ids and candidate references. People still present and open requests stay. Staff may
   **close the emergency**: the place takes no new requests (`place_closed`), says so on its public
   page with the deletion date, and deletes everything `CLOSE_GRACE_DAYS` (14) later, so families can
   still read their last answers by code.
4. **A change log that shows tampering** (`domain/audit.ts`). Every staff change (sign-in, failed
   sign-in, registration, correction, presence, asking, answers, facts, list reading, closing,
   purges, key rotation) is appended with the hash of the entry before. Entries hold an action, an
   opaque id or a count, and a fingerprint of the staff session (or of the address, for a failed
   sign-in), never names, contacts, tokens or addresses. Appending reads the last entry and inserts
   in one IMMEDIATE transaction, so the server and the rotation command never fork the chain. A
   failed write is logged and never takes the server down (the lesson of ADR 0013). Staff see the
   chain's state and recent entries in the console; `GET /api/audit/head` publishes the head,
   signed, so anyone who keeps copies can prove history was rewritten.

## Consequences

- Trust survives the length of a real emergency, and a lost key has a procedure.
- The log does not stop someone with the database file from deleting it whole, nor from rewriting
  it and the chain together: it makes that visible against any copy of an earlier signed head.
  Keeping those copies elsewhere (another place, the desk, a coordinator) is the next step.
- Viewing lists is not logged (the console refreshes every 30 s); changes are.
- Threats and their answers are listed in `docs/THREAT-MODEL.md`.
