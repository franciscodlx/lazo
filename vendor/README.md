# Vendored code

Copied unchanged from [cognizant-ai-labs/agentic-web](https://github.com/cognizant-ai-labs/agentic-web)
(Apache License 2.0, see `agentify-website/LICENSE-agentic-web.txt` and `agentify-website/runtime/LICENSE.txt`)
at commit `59efd7299d35fc4b49153d3c8436178a2c523254` (2026-12-20).

| Folder | What it is | How Lazo uses it |
| --- | --- | --- |
| `agentify-website/runtime/` | The reference browser runtime (nsdeploy, with the challenge's edits) | Copied into every published site as `runtime/`, unchanged |
| `agentify-website/scripts/` | `build_network.mjs`, `serve_site.mjs`, `check_partner.mjs` | Build and check each site's agent files |
| `agentify-website/templates/` | Templates the skill starts from | Starting point for `site.js`, the bridge and the tests |
| `conformance/` | `check_site.mjs`, the Stage 1 check judges run | `pnpm conformance <url>` |

Do not edit these files. To update them, copy a newer commit over this folder and record the commit here.
