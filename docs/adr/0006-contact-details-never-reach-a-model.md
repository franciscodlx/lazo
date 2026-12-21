# 0006 — Contact details never reach a model; inference is the site's or the visitor's

- Status: Accepted
- Date: 2026-12-21

## Context

A family's phone number, a resident's reply and a shelter's list are the most sensitive data in
the system. Agents run on a model chosen by the visitor or paid by the site; a model provider, a
partner site or text injected into a partner's answer must never be able to read or move them.

## Decision

- **Writes happen in the shelter's own window.** Leaving a request is a shared _write_ action of
  the shelter's bridge: the runtime opens the shelter's page, where the family types their
  contact; the agent only passes the description of the person sought and gets back the code.
- **A resident's reply comes back as private context** (`sly_data`): shown to the family in the
  "Private to you" note, never placed in a model request.
- **Requests to partners contain only the description** of the person sought (names, age range,
  sex, hometown), never the family's own name, phone or address. The consent card shows it.
- **Inference:** each site publishes a default, publisher-funded router (`/api/llm`, a small
  proxy on the site's own origin that adds the site's Meta Muse key, rate-limited per visitor),
  and offers BYOK (Otari, OpenRouter or any OpenAI-compatible provider) in ⚙ AI model settings.
  Shelter staff features that read photos of paper lists or voice notes use Muse server-side.
- No key appears in any published file (conformance check F1); the visitor's key goes only to
  the router they chose (P6).

## Consequences

- The site pays for default inference; the proxy enforces per-IP and daily limits so a public
  demo cannot run up a bill.
- A family with no key and no budget still gets an answer: the sweep and the signatures need no
  model at all.
