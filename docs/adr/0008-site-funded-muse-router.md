# 0008 — A site-funded Muse router, with bring-your-own-key

- Status: Accepted
- Date: 2026-12-21

## Context

A family searching after a disaster will not create an API key. Judges may not either. Spec
section 4 allows a default router that the publisher runs or pays for, marked
`llm_router.publisher_funded`, next to optional BYOK. Meta Muse (`muse-spark-1.3`) speaks the
OpenAI Chat Completions format with streamed tool calls (verified with one real call), allows
browser CORS, and is a reasoning model: with default effort it spent a 200-token budget on
reasoning and answered nothing.

## Decision

- **`@lazo/llm-proxy`**: an Express router mounted at `/api/llm/v1` on each site's own origin
  (desk and every shelter). Manifests set `base_url: "/api/llm/v1"`, `publisher_funded: true`,
  and `byok_router` to hosted Otari. The network's `llm_config.model_name` is `muse-spark-1.3`.
- **The site decides what it pays for** (`prepareCompletion`, pure and tested): the model is
  pinned whatever the request names; `max_completion_tokens` is capped (2048) and replaces
  `max_tokens`; `reasoning_effort: "low"`; only chat fields pass; at most 80 messages and 40 tools.
- **Limits**: 20 calls a minute per visitor IP, a daily ceiling for the whole site (2000 by
  default, `LLM_DAILY_REQUEST_CAP`), 512 KB bodies, an 85 s upstream timeout, abort when the
  visitor leaves.
- **Refusals are short plain text** (503 off, 429 busy or spent, 502 provider down), which the
  runtime shows as written and which always point to "add your own key". Provider bodies are never
  passed on (they could echo request details).
- Mounted **before** the shelter's 16 KB JSON parser, since a conversation is larger.
- Without `MUSE_API_KEY` the router answers 503 and visitors bring their own key: the site still
  works, and the page's forms never needed a model.

## Consequences

- Stage 1's real model request goes through this router with no judge key (`P2 page.model` PASS
  locally against Muse).
- Partner networks the desk calls run on the desk's router (spec 4, "Router-only disclosure"), so
  the desk pays for a shelter's agent when a family uses it from the desk.
- The site's Muse spend is bounded by the daily cap; set a spending limit on the key as well.
