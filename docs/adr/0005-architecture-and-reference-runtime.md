# 0005 — Architecture: hexagonal TypeScript, the reference runtime unchanged

- Status: Accepted
- Date: 2026-12-21

## Context

Stage 1 of judging is a pass/fail conformance check (`conformance/check_site.mjs`) that opens
each site in Chrome and drives it as a visitor would. The reference browser runtime from the
challenge's `agentify-website` skill already implements the spec (consent cards, `website_*`
actions, `sly_data`, bridges, BYOK and publisher-funded routers).

## Decision

- **pnpm monorepo**, TypeScript strict, Node 22+:
  - `packages/match` — matching library (ADR 0003), browser and Node.
  - `packages/protocol` — wire schemas, signing, tracing codes (ADR 0004), browser and Node.
  - `apps/shelter` — the Shelter Kit: domain ← application ← infrastructure / presentation ←
    main, enforced by ESLint import rules.
  - `apps/desk` — the family desk (iteration 3).
- **The reference runtime is vendored unchanged** (`vendor/`, Apache-2.0, commit recorded) and
  copied into every published site as `runtime/`. Lazo's own code lives in site actions, the
  bridge and the servers. We do not fork the runtime, so conformance follows the reference.
- **Fan-out by code, conversation by agents.** The runtime allows four partner calls per message.
  The family desk's agent can ask a partner network directly (consent card per origin) for
  conversational questions; the sweep across many shelters is a site action that calls each
  shelter's public, CORS-enabled check endpoint, behind one consent card that lists every origin
  (an explicit user choice, as spec section 3.2 allows), and verifies every signature.
- **Tests at every layer:** Vitest unit tests (domain, application, libraries), integration
  tests over HTTP and SQLite, the skill's Node tests for each site, Playwright + axe end to end,
  and the official conformance check against the deployed URLs.

## Consequences

- The runtime's limits (90 s per message, 4 partner calls, 140-character consent preview) are
  design inputs, documented where they shape behaviour.
- Updating the runtime means copying a newer commit into `vendor/` and re-running the checks.
