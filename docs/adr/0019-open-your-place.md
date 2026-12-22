# 0019 — Open your place: a third party can run its own Lazo place

- Status: Accepted
- Date: 2026-12-22

## Context

Lazo's impact depends on places that are not ours. Until now a new place meant reading the code,
writing a JSON file by hand and adapting a compose file meant for the demo.

## Decision

1. **A page, `/open.html` on the desk** (linked from its footer), where an organisation describes its
   place (name, kind, area, operator, https address, public facts, the desks it trusts) and gets:
   the Shelter Kit configuration (download or copy), a staff passcode, the commands to run it, the
   entry a desk operator adds to its directory, and a checklist (https, the Stage 1 check, a staff
   rehearsal, who closes the emergency). Spanish and English; works with no AI.
2. **Made in the browser, sent nowhere.** The passcode comes from `crypto.getRandomValues` (18 bytes,
   24 characters, over the kit's 16-character floor) and is shown once; the E2E test checks the page
   makes no request while generating. The place's signing key is not made here: the server makes it
   on first start and it never leaves the server.
3. **The same rules as the kit**: the generator (`site/src/lib/new-place.ts`) applies the Shelter
   Kit's limits, and its output is tested against the shelter's own `ShelterConfigSchema`.
4. **One place, one compose file** (`deploy/place.compose.yaml`): the same hardened image, one
   service, its key and list in a volume, secrets in `~/lazo-place/`.
5. **Joining a desk is a human step**: the operator sends the directory entry and the key id it
   reads on first start; the desk pins it on purpose (ADR 0004), as for the demo places.

## Consequences

- A civil-protection team can stand up a place in an afternoon (`docs/OPEN-A-PLACE.md`).
- Found on the way: the desk's places table pushed the page wider than a phone (long key ids).
  Long codes and links now wrap, and an E2E test keeps every public page within a phone's width.
