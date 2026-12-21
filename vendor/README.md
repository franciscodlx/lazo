# Vendored code

Copied unchanged from [cognizant-ai-labs/agentic-web](https://github.com/cognizant-ai-labs/agentic-web)
(Apache License 2.0, see `agentic-web/LICENSE` and `agentic-web/skills/agentify-website/runtime/LICENSE.txt`)
at commit `59efd7299d35fc4b49153d3c8436178a2c523254` (2026-12-20).

| Folder | What it is | How Lazo uses it |
| --- | --- | --- |
| `agentic-web/skills/agentify-website/runtime/` | The reference browser runtime (nsdeploy, with the challenge's edits) | Copied into every published site as `runtime/`, unchanged |
| `agentic-web/skills/agentify-website/scripts/` | `build_network.mjs`, `serve_site.mjs`, `check_partner.mjs` | Build and check each site's agent files |
| `agentic-web/skills/agentify-website/templates/` | Templates the skill starts from | Starting point for `site.js`, the bridge and the tests |
| `agentic-web/conformance/` | `check_site.mjs`, the Stage 1 check judges run | `pnpm conformance <url>` |

The folder keeps the upstream layout (`skills/`, `conformance/`) because the conformance check imports the runtime by relative path. Do not edit these files. To update them, copy a newer commit over this folder and record the commit here.
