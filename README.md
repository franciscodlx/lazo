# Lazo

**Reconnecting families after disasters, on the open agentic web.**

After an earthquake, a flood or a fire, people end up in dozens of shelters, schools and
hospitals at once. Each keeps its own list; families phone place after place; lists posted on
social media expose children and people fleeing violence; scammers call families pretending to
hold their relatives. Google Person Finder, the one widely used registry, shut down in 2019.

Lazo makes every shelter, hospital and field post an **open agentic website** that answers one
question for any caller, _"may the person I describe be here?"_, without ever publishing its
list. A family's agent asks every shelter, each after a consent card, and the **person who is
found decides** whether, and how, to be contacted.

- **No central registry.** Each shelter publishes its own agent network (Shelter Kit). Any
  agentic website can call it: the Lazo family desk, a city portal, a newspaper.
- **Code decides, models explain.** [`@lazo/match`](packages/match) matches names the way people
  really write them (two surnames, "Lupe" for Guadalupe, "Jimena" for Ximena, ages guessed by
  eye) deterministically, with reasons. The model never says "she is here".
- **The sought person decides.** Findable, ask-me-first or hidden; children are never disclosed;
  "ask first" looks exactly like "nobody here" (ADR 0002).
- **Signed answers.** Every answer carries the shelter's Ed25519 signature, checked against a
  pinned key: an impostor cannot answer as a shelter (ADR 0004).
- **Contacts never reach a model.** The family's phone is typed in the shelter's own window;
  the resident's reply comes back as private context (ADR 0006).

Built for the [Open Agentic Web Challenge](https://cognizant-agenticweb.devpost.com/) on the
[MVP Profile 0.3](https://github.com/cognizant-ai-labs/agentic-web/blob/main/docs/worldwide_agentic_web_mvp_spec.md).

## For judges

**Live:** the family desk at **https://lazo.franciscodlx.dev**, and three fictional places, each its
own agentic website and origin:
[Albergue Deportivo Norte](https://lazo-albergue-norte.franciscodlx.dev) ·
[Hospital Comunitario Sur](https://lazo-hospital-sur.franciscodlx.dev) ·
[Puesto de Socorro Xochimilco](https://lazo-puesto-xochimilco.franciscodlx.dev).
Plus [Ayuda CDMX](https://lazo-ayuda.franciscodlx.dev), a fictional relief portal that is _not_ Lazo
and uses the places anyway.
All five pass the official Stage 1 check (`pnpm conformance <url>`). No key needed: the sites pay
for Meta Muse; you can also bring your own key in ⚙ AI model settings.

In two minutes (the desk has a **“Try an example from the demo”** box that fills these in with one
click, in English or Spanish; demo video: https://youtu.be/uT4DFzAiN5c):

0. **The case in the video:** search for **José Salas Nava, 58** → Hospital Comunitario Sur wrote him
   down as "Pepe Salas Nava", and Lazo knows Pepe is José. Then tell the assistant
   _"Leave a request at Hospital Sur for José Salas Nava"_ (or in Spanish: _"Déjale una solicitud al
   Hospital Sur para José Salas Nava"_): the hospital's own network opens its own window for your
   contact, with "Text me when there is news".
1. On the desk, search for **Ximena Báez Quiroz, 34** → one consent card → the field post, which
   wrote her down by ear as "Jimena Vaes Kiroz", answers with a signed _close match_ and the reasons.
2. Search for **María Guadalupe Hernández López, 67**: she is at the shelter as "Lupe Hernandes" but
   chose _ask me first_, so every answer looks like "nobody here" — yet a request reaches her.
3. Tell the assistant, in Spanish or English: _"Busco a mi prima Ximena Báez Quiroz, tiene 34 años"_,
   then _"Déjale una solicitud en el puesto de Xochimilco"_: the field post's own network runs in
   your browser and opens its own window for your contact.
4. Call a place from any agentic site: `https://lazo-albergue-norte.franciscodlx.dev/albergue_norte`.
5. On **Ayuda CDMX**, type _pilas_ or _comida_: it found the places through Lazo's public directory,
   reads what each one needs today, and repeats each place's own "please don't bring" rule. Ask its
   assistant _"Pregúntale al hospital su horario de visitas"_: the hospital's own network answers.

**The staff side, as in the video** (judges' demo passcode: **`lazo-judges-2027`**; it cannot close the
emergency, correct people, change the place's facts or use AI intake; sessions last 2 hours):

6. After step 0, open https://lazo-hospital-sur.franciscodlx.dev/staff and sign in with the demo
   passcode (Español / English at the top). Your request is in the queue, with "Pepe Salas Nava"
   suggested: press **Go and ask this person**.
7. Press **Show this to the person**: this is the screen the person sees. Choose **Only tell them I
   am safe** (or answer, or no contact).
8. Back on the hospital's page, type your `LZ-…` code in **Already left a request?** → **Check for an
   answer**: the signed answer says only that the person is safe. If you ticked "Text me", the text
   says only that there is news.

![Architecture](docs/architecture.png)

|                                                                                                                         |                                                                                                                  |
| ----------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------- |
| ![One consent card names every place and what it receives](docs/screenshots/02-consent-card.png)                        | ![Signed answers, explained](docs/screenshots/03-signed-results.png)                                             |
| ![The family types their contact in the place's own window](docs/screenshots/04-leave-request-in-the-places-window.png) | ![Staff check rows read from a list](docs/screenshots/05-staff-intake-drafts.png)                                |
| ![The person found decides](docs/screenshots/06-the-person-decides.png)                                                 | ![The reply reaches the family](docs/screenshots/07-the-reply-reaches-the-family.png)                            |
| ![In Spanish](docs/screenshots/08-desk-in-spanish.png)                                                                  | ![The staff console offline](docs/screenshots/09-staff-console-offline.png)                                      |
| ![Ayuda CDMX, a site that is not Lazo, repeats each place's own rules](docs/screenshots/10-portal-what-can-i-bring.png) | ![Every staff change, hash-chained, without names](docs/screenshots/11-staff-change-log.png)                     |
| ![Open your place: configuration, passcode and commands made in the browser](docs/screenshots/13-open-your-place.png)   | ![Text me when there is news: for a phone with no data plan](docs/screenshots/14-text-me-when-there-is-news.png) |
| ![The light status page on a basic phone, with no JavaScript](docs/screenshots/15-light-page-no-javascript.png)         | ![Ayuda CDMX reads every place's needs](docs/screenshots/12-portal-needs-board.png)                              |

Submission text: [docs/SUBMISSION.md](docs/SUBMISSION.md) · video script: [docs/VIDEO.md](docs/VIDEO.md) ·
intake evals: [docs/EVALS.md](docs/EVALS.md) · threat model: [docs/THREAT-MODEL.md](docs/THREAT-MODEL.md).

## Try it

```shell
pnpm install
pnpm dev     # 3 demo places (:7331 shelter, :7332 hospital, :7333 field post), the family desk (:7330)
             # and Ayuda CDMX (:7334), a portal that is not Lazo
```

`pnpm dev` builds every site, starts the places, pins their keys into the desk's directory and
starts the desk. With `MUSE_API_KEY` in `.env`, both chats run on Meta Muse paid by the site;
without it, visitors bring their own key, and every form still works with no AI at all.

Add the fictional demo people (in another terminal):

```shell
for s in albergue-norte:7331 hospital-sur:7332 puesto-xochimilco:7333; do
  STAFF_PASSCODE=<your .env passcode, or dev-passcode-123> pnpm --filter @lazo/shelter seed --shelter ${s%%:*} --url http://localhost:${s##*:}
done
```

Then, at **http://localhost:7330/**, look for "Ximena Báez Quiroz, 34": the field post wrote her
down by ear as "Jimena Vaes Kiroz", and Lazo still finds her, with a signed answer. Or tell the
assistant, in Spanish or any language: _"Busco a mi prima Ximena Báez Quiroz, tiene 34 años"_.
Search for "María Guadalupe Hernández López, 67": she is at the shelter as "Lupe Hernandes" but
chose _ask me first_, so no search reveals her, yet a request reaches her. Staff consoles:
`/staff` on each place.

```shell
pnpm check     # types, lint, format, unit + integration tests (147)
pnpm e2e       # Playwright + axe (WCAG 2.2 AA): 4 sites on their own origins, desktop and phone
pnpm conformance http://localhost:7330/ --local-site   # the judges' Stage 1 check (pnpm dev running)
pnpm container:smoke   # the production image, tested as deployed
pnpm screenshots       # regenerates docs/screenshots/
pnpm load              # k6 load and abuse tests against two throwaway places (Docker)
pnpm --filter @lazo/shelter evals:intake --reader muse   # intake evals on real Muse (costs tokens)
```

Deploying: [docs/DEPLOY.md](docs/DEPLOY.md).

Requires Node 22.12+ and pnpm 12.

## Repository

| Path                                           | What it is                                                                    |
| ---------------------------------------------- | ----------------------------------------------------------------------------- |
| [`packages/match`](packages/match)             | Explainable person matching for family tracing (community library)            |
| [`packages/protocol`](packages/protocol)       | Wire format, Ed25519 signed envelopes, tracing codes                          |
| [`apps/shelter`](apps/shelter)                 | Shelter Kit: a shelter's private list, public check, requests and staff queue |
| [`vendor/`](vendor)                            | The challenge's reference runtime and checks, unchanged (Apache-2.0)          |
| [`docs/adr`](docs/adr)                         | Architecture decisions                                                        |
| [`docs/ARCHITECTURE.md`](docs/ARCHITECTURE.md) | How the pieces fit, and who sees what                                         |

## Roadmap

Built in iterations, each with tests, an ADR and its own commit.

| #   | Iteration                                                                                                                                                                                                                                                      | Status |
| --- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------ |
| 1   | Foundations: matching library, protocol and signatures, shelter domain and use cases, ADRs 0001–0006                                                                                                                                                           | Done   |
| 2   | Shelter Kit site: HTTP API + SQLite, public agentic page, agent network, bridge, staff sign-in, local conformance check                                                                                                                                        | Done   |
| 3   | Family desk: describe the person in any language, sweep every place behind one consent card, verify signatures; site-funded Muse router + BYOK                                                                                                                 | Done   |
| 4   | Staff intake with Muse: photo of a paper list and voice notes become rows staff confirm; alerts; the person's own screen                                                                                                                                       | Done   |
| 5   | Production on nitro-lab: one hardened image, a Cloudflare tunnel, one https origin per site, CI, Stage 1 on the public URLs                                                                                                                                    | Done   |
| 6   | Field-ready: Spanish and English, voice for families, an offline staff console (PWA), accessibility (axe)                                                                                                                                                      | Done   |
| 7   | Submission: architecture diagram, screenshots, video script, Devpost text, registry rows ([docs/REGISTRY.md](docs/REGISTRY.md))                                                                                                                                | Done   |
| 8   | Interoperability: Ayuda CDMX, a site that is not Lazo, finds the places through the desk's directory and calls their networks ([ADR 0013](docs/adr/0013-a-site-that-is-not-lazo.md), [docs/INTEROP.md](docs/INTEROP.md))                                       | Done   |
| 9   | Long-term trust: signed key rotation and revocation, data that expires when an emergency closes, a hash-chained change log, a [threat model](docs/THREAT-MODEL.md) ([ADR 0014](docs/adr/0014-long-term-trust.md))                                              | Done   |
| 10  | Field robustness: chaos tests (a place down, too slow, tampered), pages 13× lighter with an enforced slow-3G budget, CSV/Excel lists, k6 load and abuse tests ([ADR 0015](docs/adr/0015-field-robustness.md))                                                  | Done   |
| 11  | Measurable AI quality: intake evals (photos, voice, text, spreadsheets) scored by code, a gate against a committed baseline, [docs/EVALS.md](docs/EVALS.md) ([ADR 0016](docs/adr/0016-measurable-intake-quality.md))                                           | Done   |
| 12  | Discoverable beyond the browser: NANDA AgentFacts on every site (a place's `did:key` is its signing key) and a read-only MCP server on each place ([ADR 0018](docs/adr/0018-nanda-agentfacts-and-mcp.md))                                                      | Done   |
| 13  | Open your place: a page where an organisation gets its configuration, passcode and commands, made in its browser; one-place compose; a guide for civil protection ([ADR 0019](docs/adr/0019-open-your-place.md), [docs/OPEN-A-PLACE.md](docs/OPEN-A-PLACE.md)) | Done   |
| 14  | Otari as the second provider, measured: chat, staff photos and voice, visitor voice; a spent or refused primary rests; intake evals on Otari ([ADR 0021](docs/adr/0021-otari-as-second-provider.md))                                                           | Done   |
| 15  | Families without data: a light status page with no script (`/c`), status by text message and "text me when there is news" ([ADR 0020](docs/adr/0020-families-without-data.md))                                                                                 | Done   |

## License

Apache-2.0. The vendored runtime and checks are Apache-2.0 by their authors (see `vendor/README.md`).
