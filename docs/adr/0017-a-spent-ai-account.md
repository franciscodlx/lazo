# 0017 — A spent AI account: say so, log it, and fall back

- Status: Accepted
- Date: 2026-12-22

## Context

On 2026-12-22, after deploying iterations 8–11, every site's assistant answered "Too many messages
from this connection" to everyone, from the first message. Meta Muse was answering 429
`organization_spend_limit_exceeded`: the team's monthly spend limit, shared by every project on that
account, was reached. The router turned every provider 429 into the per-visitor message, so visitors
were told something false, the operator saw nothing in the logs, and the judges' Stage 1 check,
which makes one real model request through the site's router, failed on the desk and the portal.

## Decision

1. **Name the failure** (`@lazo/llm-proxy` `classifyFailure`): a provider 429 or 402 whose error type
   or code speaks of quota, spend limit, billing or credit is `quota`; another 429 is `busy`; anything
   else is `down`. Visitors get a true, short message for each (a spent allowance suggests their own
   key; the page's forms work without AI). The provider's body is still never passed on.
2. **Tell the operator**: a `quota` refusal is logged once every ten minutes, and
   `GET /api/llm/v1/status` reports `{ configured, upstream, at, fallback }` without the provider's
   words. `deploy.sh` reads it after every deploy and warns.
3. **Fall back** (optional): `LLM_FALLBACK_BASE_URL`, `LLM_FALLBACK_API_KEY`, `LLM_FALLBACK_MODEL` name a
   second OpenAI-compatible provider (Otari, OpenRouter…). When the first refuses or fails, the router
   tries it once, with its own model, the same token cap and no provider-specific knobs
   (`reasoning_effort`). Per-visitor and daily limits apply before either.

## Consequences

- A spent account no longer looks like abuse, and no longer takes the site's AI down when a fallback
  is set. Without one, the forms (search, leave a request, staff intake by rules) keep working.
- The operator still has to raise the limit; nothing here spends money on its own.
