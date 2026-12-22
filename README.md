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

## Try it

```shell
pnpm install
pnpm dev     # 3 demo places (:7331 shelter, :7332 hospital, :7333 field post) + the family desk (:7330)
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

| #   | Iteration                                                                                                                                                                                          | Status |
| --- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------ |
| 1   | Foundations: matching library, protocol and signatures, shelter domain and use cases, ADRs 0001–0006                                                                                               | Done   |
| 2   | Shelter Kit site: HTTP API + SQLite, public agentic page, agent network, bridge (`check_person` read, `leave_request` write in the shelter's window), staff sign-in, local conformance check       | Next   |
| 3   | Family desk: describe the person in any language, sweep every shelter behind one consent card, verify signatures, keep codes in the browser; site-funded Muse router + BYOK; three shelter origins |        |
| 4   | Staff intake with Muse: photo of a paper list and voice notes become rows staff confirm; "someone is looking for you" alerts; the resident's choice screen                                         |        |
| 5   | Production on nitro-lab: Docker, Cloudflare tunnel, one origin per shelter, rate limits, CSP, official conformance check on the public URLs, CI                                                    |        |
| 6   | Field-ready: offline intake (PWA), Spanish/English/more, voice for families, accessibility pass (axe), Playwright end to end                                                                       |        |
| 7   | Submission: architecture diagram, screenshots, video script (< 2 min), Devpost text, listing in the agentic websites registry                                                                      |        |

## License

Apache-2.0. The vendored runtime and checks are Apache-2.0 by their authors (see `vendor/README.md`).
