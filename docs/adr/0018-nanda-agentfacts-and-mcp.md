# 0018 — Discoverable beyond the browser: NANDA AgentFacts and a read-only MCP server

- Status: Accepted
- Date: 2026-12-22

## Context

The spec leaves registries, search and identity to the community and names the NANDA Index (§7).
NANDA describes agents with AgentFacts (`projnanda/agentfacts-format`, schema id
`https://agentfacts.org/schema/v1`); its reference agents serve them at `/agentfacts`. Agents that do
not run in a browser (Claude, or another organisation's back office) cannot load an agent network,
but could ask a shelter the same privacy-preserving question over MCP.

## Decision

1. **AgentFacts on all five sites** (`@lazo/site-host` `serveAgentFacts`), at `/agentfacts` and
   `/.well-known/agentfacts.json`, CORS for everyone, built on each request from the site's real
   configuration and origin: skills from its actions (languages, latency budgets), endpoints (the
   agent network first), `telemetry.retention` stating what is deleted when (ADR 0014), and
   `evaluations.auditTrail` pointing to the signed change-log head. Authentication: `none`, because
   every published read is public and privacy-preserving, and writes happen in the place's window.
2. **A place's NANDA identity is its signing key**: `provider.did` is the W3C `did:key` of the place's
   Ed25519 key (multicodec 0xed01, base58btc; checked against the method's published test vector).
   After a rotation (ADR 0014) it changes with the key; the succession links them.
3. **A read-only MCP server on each place** (`/mcp`, Streamable HTTP, stateless, JSON answers):
   `check_person`, `get_shelter_info`, `request_status`, all `readOnlyHint`, through the same use
   cases as the web, so the same signed answers, the same "ask me first looks like nobody", the
   same refusals of vague queries, and a rate limit of three times the searches' (an MCP call is
   initialize, list and call). No write tool: a family's contact is typed in the place's window.
4. **No MCP on the desk, on purpose**: its server never sees what families search for (ADR 0009). An
   agent outside the browser asks each place's `/mcp`, listed in the desk's `/directory.json`.
5. **Registering in the NANDA Index publishes**: the AgentFacts URLs are ready; the operator submits
   them (`docs/REGISTRY.md`).

## Consequences

- Any NANDA-aware client can discover Lazo's places and see, before calling, what they do, what they
  keep and how to check their answers.
- Claude Desktop or any MCP client can ask a shelter whether someone may be there, and verify the
  answer, with no new privacy surface.
- The AgentFacts repository has no licence, so Lazo does not copy its schema: tests check our own
  reading of its required fields (`packages/site-host/test/agentfacts-v1.ts`).

## Addendum (2026-12-24): the same facts as an A2A agent card

The NANDA Index (nandaindex.org) checks registered URLs as A2A agent cards or MCP server cards, not
AgentFacts. Every site now also serves `agentCard()` at `/.well-known/agent-card.json` (and the older
`/.well-known/agent.json`), built from the same `AgentFactsInput`, so the two never disagree. Its `url`
is the site's agent network; there is no `supportedInterfaces`, which would claim an A2A binding (the
index marks custom bindings "not checked"), and the real ones (open agentic web; MCP on places) are
listed as A2A `capabilities.extensions`. Lazo is registered there as `lazo` (personal entry) with the
desk's card.
