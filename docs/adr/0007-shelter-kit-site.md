# 0007 — The Shelter Kit site: works without AI, confirms in its own form

- Status: Accepted
- Date: 2026-12-21

## Context

Iteration 2 publishes each shelter as an open agentic website. In a disaster, a family may have
no AI key, a cracked phone and two bars of signal; staff have minutes, not hours. The challenge's
Stage 1 check drives the page in Chrome and must see the network run, a grounded capability
called, and a question before every irreversible action.

## Decision

1. **Everything works with no model.** The page's own search form, request form and status
   check call the same `App.page` methods as the agent's actions (`site/src/lib/shelter-page.ts`).
   The assistant is an extra way in, never the only one.
2. **Four actions, two agents.** `get_shelter_info` and `check_person` (reads),
   `leave_request` (irreversible) and `request_status` (read). The front agent `shelter_desk`
   uses them; `family_guide` holds fixed guidance on scams, separated children and what to keep
   ready. Built from a per-shelter HOCON template with the challenge's `build_network.mjs`.
3. **The confirmation is the contact form.** For its own `leave_request`, the page's confirmation
   hook opens the shelter's form: it shows who is sought, takes how to reach the family, and only
   then lets the action run. What the family types goes straight to the shelter's server
   (`PendingContact`), never through the model. On other sites, the bridge opens the same form in
   the shelter's own window (`confirmsInWindow`).
4. **Private context for codes and replies.** `leave_request` writes `tracing_code` and
   `request_status` reads it and writes `tracing_reply` as `sly_data`: the visitor sees them in a
   "Private to you" note; no model does.
5. **What the bridge shares.** `get_shelter_info` and `check_person` with every site (`"*"`),
   because they return only public facts and privacy-preserving signed answers (ADR 0002).
   `leave_request` only with trusted family desks (`LAZO_DESK_ORIGINS` at build time), never `"*"`.
6. **`/api/check` stays a POST.** The Stage 1 check warns that a read sends a POST. A GET would
   put the names of people being searched for in URLs, browser history and proxy logs. Privacy
   wins; the warning is accepted and documented here.
7. **Hosting rules from the skill:** CORS `*` only on the public agent files and the public API
   (no credentials); the sandbox worker's CSP; a strict page CSP with Trusted Types
   (`agentify-website` policy), `frame-ancestors 'self'` except for `bridge/`, which any agentic
   site may frame. Site code never parses HTML (`lib/dom.ts`).
8. **Staff console** behind a per-shelter passcode (8+ characters, compared in constant time),
   HttpOnly SameSite=Strict cookie scoped to `/api/staff`, Origin check on every call, JSON
   bodies only. Off when no passcode is set.
9. **Abuse limits per connection:** 30 checks and 30 status lookups a minute, 5 requests per 10
   minutes (`RateLimiter`), on top of the specificity rule and the two-candidate cap (ADR 0003).
10. **SQLite per shelter** (WAL), and the Ed25519 key in a `0600` file next to it.

## Consequences

- Locally, `pnpm conformance http://localhost:7331/ --local-site --scripted-only` passes Stage 1
  with one documented WARN (item 6).
- Accessibility is tested with axe (WCAG 2.2 AA) on desktop and phone, including the runtime's chat.
