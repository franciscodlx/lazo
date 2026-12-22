# Use Lazo's places from your own site

Every Lazo place (shelter, hospital, field post) is an open agentic website. You don't need Lazo's
permission or its servers to use them: your site's agents can call their networks, and your page
can read their public files. This is how [Ayuda CDMX](../apps/portal) does it (ADR 0013).

## 1. Find the places

The family desk publishes its pinned directory, with CORS for everyone:

```
GET https://lazo.franciscodlx.dev/directory.json
```

Each entry has `id`, `name`, `kind`, `locality`, `origin`, `network`, `keyId` and `publicKey`
(Ed25519). Review the places you want and approve them in your own config: your CSP and your
manifest's `allowed_peers` are static, so contact only what you approved.

## 2. Call a place's agent network (partner tool)

Add the place's network URL to your front agent's tools, its label to `link_labels` and its
origin to `allowed_peers`, then build with the challenge's `build_network.mjs`:

```hocon
"link_labels": {
    "https://lazo-albergue-norte.franciscodlx.dev/albergue_norte": "Albergue Deportivo Norte"
},
...
"tools": ["website_your_action", "https://lazo-albergue-norte.franciscodlx.dev/albergue_norte"]
```

```json
"allowed_peers": ["https://lazo-albergue-norte.franciscodlx.dev"]
```

The place's network runs in your visitor's browser, on your model router, after the visitor
agrees on the runtime's consent card. Its bridge shares, with every site:

| Action             | What it returns                                                                 |
| ------------------ | ------------------------------------------------------------------------------- |
| `get_shelter_info` | Public facts: address, hours, services, needs, what not to bring, safety notice |
| `check_person`     | A signed, privacy-preserving answer: never a name, never "here" (ADR 0002)      |

`leave_request` (a family leaves a request) is shared only with family desks the place trusts,
because the family types its contact in the place's own window (ADR 0006).

## 3. Or read the public files from your page (no model)

| Endpoint                                     | Notes                                                                                                                                                     |
| -------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `GET <origin>/api/info`                      | Public facts, as above. CORS `*`.                                                                                                                         |
| `POST <origin>/api/check`                    | Signed answer (`SignedEnvelope`); verify it against the key in the directory with `@lazo/web-kit` `checkAnswer`. POST so names stay out of URLs and logs. |
| `GET <origin>/.well-known/lazo-shelter.json` | The place's identity and public key.                                                                                                                      |

Rules that come with the data: never present a "possible match" as "the person is here"; never put
a family's contact in a partner request; repeat a place's reasons and rules, don't rewrite them.

## 4. Reuse the pieces

- `@lazo/match`: explainable matching for Spanish and English names.
- `@lazo/web-kit`: Trusted-Types-safe DOM, consent for multi-site sweeps, signed-answer checks, i18n.
- `@lazo/llm-proxy`: a capped, site-funded OpenAI-compatible router (+ voice) for your own site.
- `apps/shelter` (Shelter Kit): one command per place, from a JSON config.

## 5. From an agent outside the browser: MCP (ADR 0018)

Each place runs a read-only MCP server at `<origin>/mcp` (Streamable HTTP, stateless):

| Tool               | Answer                                                                                                         |
| ------------------ | -------------------------------------------------------------------------------------------------------------- |
| `check_person`     | `{ givenNames, firstSurname?, secondSurname?, ageYears?, sex?, hometown? }` → a signed answer, as `/api/check` |
| `get_shelter_info` | public facts                                                                                                   |
| `request_status`   | `{ code }` → a signed status, as `/api/status/:code`                                                           |

For example, in an MCP client config:

```json
{
  "mcpServers": {
    "albergue-norte": { "type": "http", "url": "https://lazo-albergue-norte.franciscodlx.dev/mcp" }
  }
}
```

Verify every answer against the place's key (`/.well-known/lazo-shelter.json`, or the key pinned in
the desk's `/directory.json`). There is no write tool: families leave requests in the place's window.

## 6. Discovery: NANDA AgentFacts

Every Lazo site describes itself in the AgentFacts v1 format at `/agentfacts` (and
`/.well-known/agentfacts.json`). A place's `provider.did` is the `did:key` of the key that signs its
answers.
