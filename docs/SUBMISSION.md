# Devpost submission — Lazo

> Copy each section into the matching Devpost field. Fill the `{{…}}` placeholders before submitting.

**Project name:** Lazo
**Tagline:** Reconnecting families after disasters: every shelter is an agentic website, and the person who is found decides.
**Site URL:** https://lazo.franciscodlx.dev
**Video:** https://youtu.be/uT4DFzAiN5c
**Code:** https://github.com/franciscodlx/lazo (Apache-2.0)

## Inspiration

After an earthquake, a flood or a fire, people end up in dozens of places at once: municipal
shelters, schools, churches, hospitals, field posts. Each keeps its own list — on paper, in a
spreadsheet, in a Facebook post. Families phone place after place. Lists posted publicly expose
unaccompanied children and people fleeing violence, and extortionists call families claiming to
hold their relatives. Google Person Finder, the one widely used registry, shut down in 2019.

We built Lazo ("tie, bond" in Spanish) for the way this actually happens in Mexico City, where
we live, and with the principles the Red Cross Restoring Family Links teams work by: **the sought
person decides**, children are never exposed, and nobody pays.

## What it does

Lazo is two kinds of open agentic websites:

- **Every shelter, hospital and field post runs its own agentic website** (the _Shelter Kit_). Its
  list never leaves its own server. It answers one question for anyone, "may the person I describe
  be here?", with a **signed** answer that never contains a name, a photo, a bed or a room — and
  that looks exactly like "nobody here" when the person chose _ask me first_, or is a child.
- **The family desk** (https://lazo.franciscodlx.dev) lets a family describe the person once, in
  their own words and language (typed or spoken). One consent card shows every place and exactly
  what each one receives; code then asks them all and checks each answer's Ed25519 signature
  against the key pinned for that place. Its agent can leave a request at a place through that
  place's own agent network — the place opens its own window, where the family types how to
  reach them, so their phone number never passes through a model.
- **Staff** register arrivals from a **photo of a paper list** or a **voice note** (Meta Muse reads
  them into draft rows staff check one by one; misspellings are kept on purpose), see which
  families are already looking for someone like the person, and hand their device to the person,
  who decides on a bilingual screen: answer, say only "I am safe", no contact, or "this is not me".
  The console works **offline** and sends its queue, once, when the network returns.
- **Ayuda CDMX** (https://lazo-ayuda.franciscodlx.dev), a fictional relief portal built as if by
  someone else, proves the places are open: it finds them through the desk's public directory, reads
  what each needs today, groups needs in Spanish and English by code, repeats each place's own "please
  don't bring" rule, and its assistant asks any place's own network directly. No place changed for it.

Try it in two minutes. The desk has a **"Try an example from the demo"** box that fills in each
search with one click, in English or Spanish (Español / English button at the top):

0. **The case in the video:** search for **José Salas Nava, 58**. Hospital Comunitario Sur wrote him
   down as "Pepe Salas Nava": Lazo knows Pepe is José. Then tell the assistant, in English or Spanish:
   _"Leave a request at Hospital Sur for José Salas Nava"_ / _"Déjale una solicitud al Hospital Sur
   para José Salas Nava"_. The hospital's own window takes your contact, with "Text me when there is
   news".
1. Open https://lazo.franciscodlx.dev and search for **Ximena Báez Quiroz, 34**. The field post
   wrote her down by ear as "Jimena Vaes Kiroz": Lazo still finds her, and explains why.
2. Search for **María Guadalupe Hernández López, 67**. She is at the shelter as "Lupe Hernandes"
   but chose _ask me first_: no search reveals her, yet a request you leave reaches her.
3. Or tell the assistant, in Spanish or English: _"Busco a mi prima Ximena Báez Quiroz, tiene 34
   años"_ — it runs on Meta Muse paid by the site, no key needed (or bring your own key).
4. On Ayuda CDMX, type _pilas_ or _comida_, or ask its assistant for the hospital's visiting hours.
5. Any agentic website can call the places' networks: e.g.
   `https://lazo-puesto-xochimilco.franciscodlx.dev/puesto_xochimilco`.
6. **The staff side, as in the video.** Open https://lazo-hospital-sur.franciscodlx.dev/staff and
   sign in with the judges' demo passcode **`lazo-judges-2027`** (it cannot close the emergency,
   correct people, change the place's facts or use AI intake; sessions last 2 hours). Your request
   from step 0 is in the queue with "Pepe Salas Nava" suggested: **Go and ask this person** → **Show
   this to the person** → **Only tell them I am safe**. Then, on the hospital's page, type your
   `LZ-…` code in **Already left a request?**: the signed answer says only that the person is safe.

All places and people in the demo are fictional.

## How we built it

- **Spec:** MVP Profile 0.3. Every site publishes `agent-manifest.json`, a two-agent
  `.network.json` built with the challenge's `build_network.mjs`, the action bridge and discovery
  files, served with CORS on the public agent files only. The reference runtime is used
  **unchanged**. All five public sites **pass the official Stage 1 check**, including the real
  model request.
- **Agent networks:** each place: `shelter_desk` + `family_guide`, four site actions
  (`get_shelter_info`, `check_person`, `leave_request` (irreversible, confirmed in the place's own
  form), `request_status`), with `sly_data` for tracing codes and replies. Desk: `lazo_desk` +
  `lazo_guide`, one partner tool per place, `from_downstream`/`to_upstream` rules for the code.
- **Code decides, models explain.** `@lazo/match` is a deterministic, explainable matcher for
  Spanish and English names: two surnames and particles, record abbreviations ("Ma.", "Gpe."),
  nicknames ("Lupe" = Guadalupe, "Pepe" = José), Spanish phonetics ("Jimena" = Ximena,
  "Vaes" = Báez — but never Hernández = Fernández), handwriting slips, and estimated ages (a father
  and son with the same name never match). Agents only repeat its reason codes.
- **Trust:** each place signs every answer (Ed25519, WebCrypto); the desk pins keys in a published
  directory and verifies signature, place and question digest in the browser. Strict CSP with
  Trusted Types, no third-party scripts, per-IP limits, no COOP so partner windows keep their
  opener.
- **Inference:** a site-funded router on each origin (`@lazo/llm-proxy`, spec §4 "Default
  inference") that pins Meta Muse, sets low reasoning effort, caps tokens and limits each visitor
  and the day; BYOK (Otari, OpenRouter, any OpenAI-compatible router) for visitors who want it.
  Muse also reads list photos (vision, strict JSON schema) and voice (speech recognition).
- **Otari as the second provider, measured:** when Muse's account is spent or its key refused, chat,
  staff photo and voice intake and visitor voice all go through Otari, and the spent provider rests
  for 10 minutes instead of failing every message. With Muse broken on purpose, the judges' Stage 1
  check still passed, answered by Otari's model. Otari runs the same intake evals with the same
  floors: 100 % of rows found, none invented, 96.4 % of fields, about US$0.002 a run.
- **Field-ready:** Spanish and English everywhere, speak-instead-of-typing, read-aloud with the
  browser's own voice, a staff PWA with an IndexedDB queue and idempotent registration.
- **Anyone can open a place:** an "Open your place" page gives a shelter its configuration, a
  passcode made in its browser, the commands to run it and what to send a desk; a guide walks a
  civil-protection team through it ([OPEN-A-PLACE.md](OPEN-A-PLACE.md)).
- **Discoverable beyond the browser:** every site publishes NANDA AgentFacts (a place's `did:key` is
  the key that signs its answers) and the same facts as an A2A agent card; Lazo is **registered in the
  NANDA Index** (entry `lazo`, card check: valid). Each place also runs a read-only MCP server, so
  Claude or any MCP client can ask a shelter, with the same signed, privacy-preserving answers.
- **For families without data:** every place has a light status page with no script, under 10 KB,
  that works in Opera Mini or with JavaScript off. A place can also turn on text messages: a family
  texts its code and gets the state back, or asks to be told by text when there is news. That text
  says only "there is news", so a mistyped number learns nothing.
- **Trust that lasts an emergency:** keys rotate without re-pinning (the old key signs the new one;
  the browser follows the chain) and a stolen key is revoked in the directory; lists expire (people who
  left and finished requests after 90 days; everything 14 days after staff close the emergency); every
  staff change is hash-chained, without names, with a signed head anyone can keep. A
  [threat model](THREAT-MODEL.md) maps 19 threats to the tests that answer them.
- **Built for the field, with numbers:** one search survives a place down, a place too slow and a
  tampered answer at once, and says which; pages are usable in ~3.5 s on slow 3G with a slow CPU
  (budget enforced in CI); staff open the Excel lists they already keep (CSV or pasted cells, read by
  rules, no model); k6 shows a place with 2000 people answering 60 searches/s at p95 7.6 ms, and one
  connection hammering it gets exactly 30 a minute.
- **AI quality you can check:** the intake readers are scored by code on a committed dataset (photos,
  voice notes, typed lists, an Excel paste, and notices that are not lists) with a gate against the
  baseline. Muse: every row found, none invented, spelling kept as written, 99.5 % of fields; Otari,
  the fallback: every row found, none invented, 96.4 % of fields, US$0.002 a run
  ([docs/EVALS.md](EVALS.md)). The first run found three defects in the no-AI reader, now fixed.
- **Engineering:** TypeScript monorepo, Clean Architecture enforced by ESLint, 22 ADRs and a threat
  model, 367 unit/integration tests, 73 Playwright end-to-end tests with axe (WCAG 2.2 AA) on desktop
  and phone (chaos and performance budgets included), k6 load tests, a container smoke test that runs
  the Stage 1 check inside the production image, one hardened Docker image deployed as five https
  origins on a homelab behind a Cloudflare tunnel. The site-funded AI router names a spent provider
  account and falls back to Otari, measured with the same evals.

## Challenges we ran into

- The runtime allows four partner calls per message; a city can have fifty shelters. We split the
  work: code sweeps every place behind one explicit consent card; agents handle conversation and
  cross-site writes.
- Privacy leaks hide in small places: a "possible match", a "we are asking someone" status or a
  visible "declined" each tell a searcher the person is there. Lazo's family-visible states are
  deliberately coarse, and "ask me first" is tested to be identical to "nobody here".
- The official partner rule says "never put names in a request" — in family tracing, the name of
  the person sought _is_ the request. We kept the official text and added one Lazo line.
- Browser security bit us twice, usefully: helmet's default Cross-Origin-Opener-Policy silently
  broke partner write windows, and Trusted Types blocked our service worker until we registered it
  through the runtime's own policy.
- Testing the portal with a real model found a bug that would have hurt on launch day: a visitor who
  pressed Stop mid-answer crashed the whole server, because a streamed response was piped without an
  error handler. Every Lazo site shared it; a regression test now reproduces it.
- Muse is a reasoning model: with default effort it spent the whole token budget thinking. The
  site's router now sets low effort for tool-calling turns.
- On day two our Muse account hit its monthly spend limit and every assistant stopped, including
  the judges' Stage 1 model check. Lazo now tells a spent account from a busy one, rests it, and
  falls back to Otari for chat, photos and voice. We broke Muse's key on purpose and the official
  check still passed.

## Accomplishments that we're proud of

- A real cross-site flow on the open agentic web: the desk's agent loads a field post's network in
  the family's browser, the field post opens its own window, the family types their contact there,
  and the tracing code comes back as private context — no model ever sees it.
- A matcher that finds "Ximena Báez Quiroz" in "Jimena Vaes Kiroz" and explains why, in Spanish or
  English, without ever confusing Hernández and Fernández.
- The screen where the person found decides.

## What we learned

Federation is not decoration here: it is the reason an open agentic web fits family tracing better
than a platform. And the strongest privacy feature is often an answer that says less.

## What's next

Pilot the Shelter Kit with a civil-protection or Red Cross team; more languages (Nahuatl, Haitian
Creole, Arabic); photos of people matched by staff only; texts turned on with a real number per
place (A2P registration for US phones); listing each place in the NANDA Index under a verified domain.

## Built with

TypeScript · Node.js · Express · SQLite · esbuild · the Open Agentic Web reference runtime
(nsdeploy) · Neuro SAN HOCON · Meta Muse (chat, vision, speech recognition) · Mozilla Otari (fallback chat, vision, speech) · WebCrypto Ed25519 ·
IndexedDB · Service Workers · Web Speech API · Playwright · axe-core · Vitest · Docker ·
Cloudflare Tunnel

## New during the submission period

Lazo was created from scratch during the submission period (first commit 2026-12-21).

## Otari (optional field)

Otari account email: {{OTARI_EMAIL}}

Lazo uses Otari as the second provider for every model call (chat, vision, speech), and visitors can
pick hosted Otari as their own router. A problem we faced: `/models` lists `alibaba/qwen3.8-flash`
with image input, but every photo we sent it returned 502 "All upstream providers failed", and
`qwen3.7-plus` returned 424 "provider rejected the gateway's credentials". We only found out by
calling each model. A live per-model status, or an error that named the modality or upstream that
failed, would have saved that time. What worked well: `usage.cost_usd` on every response, which let
our evals report the exact cost of a run.

## Additional tools shared with the community

- **`@lazo/match`** — explainable, deterministic person matching for Spanish and English names.
- **Shelter Kit** — turns any shelter's configuration into a conforming agentic website.
- **`@lazo/llm-proxy`** — a capped, site-funded OpenAI-compatible router (+ voice) for agentic sites.
- **Ayuda CDMX + [docs/INTEROP.md](INTEROP.md)** — a template and a guide for any site that wants to use
  Lazo's places: discovery through the public directory, partner tools, public endpoints.
- **`@lazo/web-kit`** — Trusted-Types-safe DOM, one-card consent for multi-site sweeps, signed-answer
  checks, desk ↔ site hand-off without a server, two-language pages.
