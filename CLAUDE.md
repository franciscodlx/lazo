# CLAUDE.md — Lazo

Open Agentic Web Challenge (Cognizant / Devpost). Deadline **2027-01-11 16:00 UTC** (10:00 CST).
Stage 1 = pass/fail `vendor/agentic-web/conformance/check_site.mjs` on the public URL; Stage 2 = technology,
design, impact, idea (equal weight). Video < 2 min, narrated by the user (not AI). All submission
materials in **English**; chat with the user in Spanish.

Lazo: family reunification after disasters. Each shelter/hospital publishes its own agent network
(Shelter Kit, `apps/shelter`); the family desk (`apps/desk`) asks them all. Read
`README.md`, `docs/ARCHITECTURE.md` and `docs/adr/` first.

## Rules

- **Never `git commit` or `git push`** unless the user asks: they commit. At the end of each
  iteration, give the commit message (Conventional Commits, English, header ≤ 100) and how to test.
- **Secrets:** `.env` at the root. Do not read or print values; check only that a variable exists.
  Muse costs tokens: tests and CI never call it (use fakes); real calls only with the user's OK.
- **Layers:** domain ← application ← (infrastructure | presentation) ← main. ESLint enforces it.
- **Privacy model (ADR 0002) is non-negotiable:** `disclosureFor` decides; `ask_first` must stay
  indistinguishable from "nobody here"; minors are never disclosed; family-visible states stay
  coarse (`publicState`). Any new answer field needs a test that it leaks nothing.
- **Matching (ADR 0003):** only `@lazo/match` decides matches. Agents explain reason codes; they
  never compute bands. New spelling cases become tests in `packages/match/test`.
- **Signatures (ADR 0004):** every public answer is a `SignedEnvelope`; verify against pinned keys.
- **Contacts (ADR 0006):** family contact only in the shelter's own window; resident reply only
  as `sly_data`. Never put names, phones or codes in a partner request.
- **Runtime:** `vendor/agentic-web/skills/agentify-website/runtime` is copied into sites unchanged. Do not edit it,
  the build's generated files, or `*.network.json` by hand (rebuild from `.hocon`).
- **Shelter site (ADR 0007):** the page must work with no model; page forms and agent actions share `App.page`.
  The contact form is `leave_request`'s confirmation (`PendingContact`); site code never parses HTML.
  `/api/check` stays POST (privacy) — its Stage 1 WARN is accepted.
- **Model router (ADR 0008):** `@lazo/llm-proxy` decides model, effort and token cap; never pass provider
  bodies on; refusals are short plain text. It is mounted before any small JSON body parser.
- **Desk (ADR 0009):** every place contact goes through the consent card (`askToContact`) or the runtime's;
  every answer through `checkAnswer`. Nothing about families is stored server-side. No COOP header on any
  site (opener links). zod `jitless` is set in `@lazo/protocol` before any schema.
- **Intake (ADR 0010):** readers only make drafts; registering is always a staff action, row by row. Media checked
  by bytes (`domain/media.ts`); audio is 16 kHz mono WAV made in the browser. Images/audio never stored or logged.
  `pnpm --filter @lazo/shelter intake:sample` runs real Muse on `apps/shelter/samples/` (costs tokens).
- **Production (ADR 0011, docs/DEPLOY.md):** one image, four services (`deploy/compose.yaml`), ports 7330–7333 on
  127.0.0.1 of nitro-lab; tunnel routes are added by the user in the Cloudflare dashboard. `pnpm container:smoke`
  before any deploy. **Never deploy (`pnpm deploy:homelab`) unless the user asks.** Production refusals live in
  `productionProblems` (shelter `infrastructure/config.ts`, desk `src/config.ts`), with tests.
- CI stub comes from `~/Dev/ci/github-franciscodlx/callers/lazo` (edit there, then `scripts/install-callers.sh lazo <repo> --apply`).
- **Field-ready (ADR 0012):** every visible text in both languages: `data-es` in HTML, `tr(en, es)` in code; tests pin
  English (`test/setup.ts`, `useLang`) because Node reads the machine's language. The staff service worker caches only
  the console (list from esbuild's metafile); offline registrations go through `registerOrQueue` with a `clientId`.
  Anything that loads a script URL under Trusted Types uses the runtime's `trustedScriptUrl`.
- After changing `directory/*.json` or a place's key: `pnpm --filter @lazo/desk pin` then rebuild the desk.
- **Portal (ADR 0013):** `apps/portal` is Ayuda CDMX, a site that is _not_ Lazo: it finds places through the desk's
  `/directory.json` and contacts only those approved in `apps/portal/sites/<name>.json`. Needs grouping is code
  (`site/src/lib/needs.ts`); it never searches for people. Places must not change for it.
- **Long-term trust (ADR 0014, docs/THREAT-MODEL.md):** `checkAnswer` takes `KeyTrust` (revoked keys, published succession);
  rotation = `rotate-key` (old key signs the new), stolen key = `revoke` in the desk's pinned directory, never rotation.
  Every staff change goes through `auditStaff` into the hash chain (no names, tokens or addresses); audit writes never
  throw out of a response. Retention: `purgeExpired` hourly; closing = `CloseEmergency` (no new requests, delete after grace).
- **Field robustness (ADR 0015):** `@lazo/protocol` uses `zod/mini` (it reaches every page; wrap its schemas with
  `z.optional(…)` in server zod); site builds are minified; `e2e/budget.spec.ts` enforces slow-3G budgets, `e2e/chaos.spec.ts`
  failure handling. Spreadsheets (`rowsFromTable`) are read by rules, never by a model. `pnpm load` = k6 (Docker), ports 7348–7349.
- **Intake evals (ADR 0016, docs/EVALS.md):** `apps/shelter/evals/`. The rules gate runs in `pnpm check`; Muse runs by hand
  (`evals:intake --reader muse`, ~13 calls) before changing an intake prompt, model or reader, then `--promote` and
  `pnpm format`. Expected rows say only what the input says (no sex guessed from names). Never loosen a floor to go green.
- **Provider refusals (ADR 0017):** `classifyFailure` tells quota from busy from down; never show a provider's body;
  `/api/llm/v1/status` for the operator; optional `LLM_FALLBACK_*` provider tried once.
- **NANDA + MCP (ADR 0018):** `serveAgentFacts` on every site (`/agentfacts`); a place's `provider.did` is the did:key of its
  signing key. Places have a read-only MCP at `/mcp` (no write tools, same use cases); the desk has none on purpose.
- **Open your place (ADR 0019):** `apps/desk/site/src/lib/new-place.ts` mirrors the Shelter Kit's limits (tested against
  `ShelterConfigSchema`); the page sends nothing; `deploy/place.compose.yaml` runs one place. Every public page must fit a phone
  (`e2e/phone-layout.spec.ts`).
- **Otari (ADR 0021):** second provider for chat, intake (photo/text/voice) and visitor voice via `LLM_FALLBACK_*`; a primary
  refused for quota or key rests 10 min (`REST_MS`); intake fallback only on `IntakeUnavailableError`; `completeSplit` and
  `unescapeUnicode` apply to every reader. `evals:intake --reader otari` (~10 calls, ~US$0.002), same floors as Muse; `--report` rewrites EVALS.md.
- **Families without data (ADR 0020):** `/c` is server-rendered, no script, < 10 KB, CSP by stylesheet hash; codes are posted,
  never in URLs. Texts are off unless `SMS_PROVIDER` is set per place; a news text never carries the reply or the state;
  texts are GSM-7 (`toGsm7`); outbox rows are deleted once sent/given up; inbound needs Twilio's signature; simulator never in production.
- **Judges' demo access (ADR 0022):** `STAFF_DEMO_PASSCODE` (published) opens `demo` sessions; the server refuses `DEMO_REFUSED`
  routes with `403 not_in_demo` (no corrections, presence, facts, closing or AI intake), 2-hour sessions. A new staff route that
  changes shared data or calls a model must be added to `DEMO_REFUSED`, with a test.
- `@lazo/llm-proxy` streams with `stream/promises.pipeline`, never `.pipe()` (a visitor who stops must not crash the server).
- Ports: 7330 (desk), 7331–7333 (demo places), 7334 (portal), 7335–7339 (E2E stack: portal 7335, desk 7336, places 7337–7339).

## Commands (from the root)

- `pnpm check` (types + lint + format + tests) · `pnpm demo` (terminal walkthrough)
- `pnpm dev` (3 places on 7331–7333 + desk on 7330 + portal on 7334; pins keys; passcode from .env or `dev-passcode-123`) · `pnpm dev:shelters` (places only)
- `pnpm e2e` (Playwright + axe; own stack `scripts/e2e-stack.mjs`: portal 7335, desk 7336, places 7337–7339, temp data, no model)
- `pnpm conformance <url> [--local-site --scripted-only]` (judges' Stage 1 check; finds Chrome itself)
- `pnpm --filter @lazo/shelter build:site --all` → `apps/shelter/dist/sites/<id>/` (templates in `apps/shelter/site/`;
  `LAZO_DESK_ORIGINS` = origins allowed to open `leave_request`'s window)
- `STAFF_PASSCODE=… pnpm --filter @lazo/shelter seed --shelter <id> --url <url>` (fictional demo people)
- `SHELTER=<id> pnpm --filter @lazo/shelter rotate-key` · `pnpm --filter @lazo/desk revoke --key <id> --reason "…"`
- `pnpm --filter @lazo/match test:coverage` (and the same for `protocol`, `shelter`)
