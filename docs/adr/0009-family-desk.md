# 0009 — The family desk: one consent card, pinned places, nothing stored about families

- Status: Accepted
- Date: 2026-12-21

## Context

A family should describe the person once and have every place asked. The reference runtime
allows at most four partner calls per message, one per partner, and a city can run fifty
shelters. Answers must be trustworthy (ADR 0004), and the family's searches and requests are
the most sensitive data of all.

## Decision

1. **Sweep by code, behind one consent card.** `search_places` (page button or agent action)
   first opens a dialog naming every place (name, kind, host) and the exact description each will
   receive; the family can untick places. Asking several origins in one go is that explicit
   choice (spec 3.2 "Consent": relaxation only by explicit user choice). Then the browser calls
   each place's public `/api/check` in parallel (8 s timeout each). Declining sends nothing
   (tested).
2. **Every answer is checked by code** (`checkAnswer`): signature against the pinned key, the
   place id it names, and the digest of the exact question. Failures show as "ignore this
   answer", never as a match.
3. **A pinned directory is the trust anchor.** `directory/<name>.json` lists origins;
   `pnpm --filter @lazo/desk pin` fetches each `/.well-known/lazo-shelter.json` and writes
   `<name>.pinned.json` (printed fingerprints for a person to check), published as
   `/directory.json` (CORS) and used at build time for `allowed_peers`, partner tools and
   `link_labels`, and for the page's CSP (`connect-src`, `frame-src`).
4. **Partners for conversation and writes.** Each place's network is a partner tool of
   `lazo_desk`. Leaving a request through the agent goes through the runtime's consent card, then
   the place's bridge opens `leave_request` in the place's own window; the code comes back as
   `sly_data` (`allow.from_downstream`) and `remember_request` saves it without the model seeing
   it. Nothing goes downstream (`to_downstream: false`).
5. **The no-AI hand-off.** "Leave a request at <place>" opens the place's page with the search in
   the URL fragment (`#lazo-search=…`, never sent to any server; the place clears it). After the
   family leaves a request there, the place posts `{type: 'lazo/request-left', shelterId, code}`
   to `window.opener`, only to desk origins it trusts (`LAZO_DESK_ORIGINS`); the desk accepts it
   only from a pinned origin whose id matches.
6. **Requests live in the browser** (`localStorage`, "My requests"); statuses are fetched from
   each place by code and verified. The desk's server stores nothing about families: it serves
   files and pays for the model.
7. **No `Cross-Origin-Opener-Policy`** on desk or places: helmet's default (`same-origin`) cut
   `window.opener` and broke both the partner write window and the hand-off (found in a real run;
   now tested).
8. **zod runs jitless** in the browser (`config({ jitless: true })` before the first schema): the
   strict CSP rightly blocks its `new Function` probe, which otherwise logs an error.
9. **The official `partner_rules` text is kept**, followed by a Lazo line: the name and age of the
   person sought are the request; the family's own details and tracing codes never are.

## Consequences

- Locally, Stage 1 passes on the desk with a real Muse request and the partner check (`P5`).
- A visitor on another device does not see their list: that is the price of storing nothing. The
  page offers "Add a code you got elsewhere".
