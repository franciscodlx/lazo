# Architecture

Lazo is two kinds of open agentic websites (MVP Profile 0.3) and two shared libraries.

```mermaid
flowchart LR
  subgraph Family["Family's browser (family desk origin)"]
    UI[Chat + search form] --> RT[Reference runtime<br/>agent network]
    RT -->|website_sweep_shelters<br/>one consent card, N origins| SW[Sweep action]
    SW --> VER[Verify Ed25519<br/>against pinned keys]
  end
  subgraph S1["Shelter A origin"]
    P1[Public page + agent network] --- B1[bridge: check_person (read, *)<br/>leave_request (write, own window)]
    B1 --> API1[(Shelter server<br/>private list, SQLite)]
  end
  subgraph S2["Hospital B origin"]
    B2[bridge + check endpoint] --> API2[(private list)]
  end
  RT -->|partner network call<br/>consent card| P1
  SW -->|POST /api/check<br/>CORS, signed answer| API1
  SW --> API2
  RT -->|model calls| R[(Router: site-funded Muse proxy<br/>or visitor's own key)]
```

## Packages

| Package          | Role                                                    | Runs in                    |
| ---------------- | ------------------------------------------------------- | -------------------------- |
| `@lazo/match`    | Deterministic, explainable person matching (ADR 0003)   | Browser, Node              |
| `@lazo/protocol` | Wire schemas, Ed25519 signing, tracing codes (ADR 0004) | Browser, Node              |
| `@lazo/shelter`  | Shelter Kit: list, check, requests, staff queue         | Node server + static site  |
| `@lazo/desk`     | Family desk (iteration 3)                               | Static site + small server |

## Shelter Kit layers (`apps/shelter/src`)

```
domain/          Resident, findability and disclosure (ADR 0002), TracingRequest state machine,
                 suggestions. Pure functions, no I/O.
application/     Use cases (CheckPerson, LeaveTracingRequest, GetTracingStatus, RegisterResident,
                 CorrectResident, RecordPresence, ListOpenRequests, AskResidentAboutRequest,
                 RecordResidentAnswer, CloseTracingRequest) and the ports they need.
infrastructure/  Adapters: memory (tests, demo), SQLite (iteration 2), Ed25519 signer, clock, ids.
presentation/    HTTP API: public (CORS, signed, rate-limited), same-origin requests, staff console
                 (passcode cookie), static site with the skill's hosting headers and a strict CSP.
main/            Composition root (`shelterContainer`) and the server entry point.
```

ESLint forbids imports that point outwards (`eslint.config.mjs`).

## Shelter site (`apps/shelter/site`, ADR 0007)

```
static/            index.html (public page), staff.html, styles.css — {{PLACEHOLDERS}} per shelter
network.hocon.tpl  two agents: shelter_desk (4 website actions) + family_guide
agent-manifest.tpl.json
src/page.ts        the page's own forms (no AI needed)
src/site.ts        boots the reference runtime; leave_request's confirmation = the contact form
src/site-actions.ts  get_shelter_info, check_person, leave_request, request_status
src/bridge/        what other agentic sites get: two reads for "*", leave_request in a window
src/staff.ts       staff console
```

`scripts/build-site.ts` renders a shelter from `shelters/<id>.json`, bundles with esbuild (shared
chunks, so the page and the actions share one `App.page`), copies the runtime unchanged and runs
the challenge's `build_network.mjs`.

## What each party sees

| Data                                            | Family's model         | Partner sites            | Shelter staff                 | Family                    |
| ----------------------------------------------- | ---------------------- | ------------------------ | ----------------------------- | ------------------------- |
| Description of the person sought                | yes (they typed it)    | yes, on the consent card | yes                           | yes                       |
| Whether an `open` adult may be here             | yes, as band + reasons | no                       | yes                           | yes                       |
| Whether an `ask_first` person / a child is here | never                  | never                    | yes                           | never (until they choose) |
| Family's phone / contact                        | never                  | never                    | yes (typed in shelter window) | yes                       |
| Resident's reply                                | never (`sly_data`)     | never                    | yes                           | yes                       |
| Shelter list                                    | never                  | never                    | yes                           | never                     |

## Ayuda CDMX portal (`apps/portal`, ADR 0013)

A site that is not Lazo, to show the places are open: it reads the desk's public directory, keeps
the places its operator approved, and reads each one's public facts from the browser.

```
sites/<name>.json          approved desk + places (origin AND network must match the directory)
site/src/lib/places.ts     discoverPlaces (directory ∩ approved, fallback to approved), readNeeds (8 s timeout each)
site/src/lib/needs.ts      aggregateNeeds, whereToBring (categories by folded words, place's own words, do-not-bring rules), isStale
site/src/lib/portal.ts     App.portal: one board for the page and the agent, cached a minute
site/src/site-actions.ts   needs_board, where_to_bring, list_places (bridge shares the first two with every site)
network.hocon.tpl          ayuda_cdmx (+ one partner tool per approved place) and giving_guide
```

## Family desk (`apps/desk`, ADR 0009)

```
directory/<name>.json      origins to ask      → pnpm pin →  <name>.pinned.json (keys)  → /directory.json
site/src/lib/sweep.ts      parallel /api/check, checkAnswer (key, place, question), checkStatus
site/src/lib/consent.ts    one card: every origin and exactly what each receives
site/src/lib/desk.ts       App.desk: search, openPlace (#lazo-search=…), remember, statuses, postMessage listener
site/src/site-actions.ts   list_places, search_places, remember_request (reads sly_data), my_requests
network.hocon.tpl          lazo_desk (+ one partner tool per place) and lazo_guide
src/app.ts, src/server.ts  static site + /api/llm/v1; stores nothing about families
```

Sequence of a request left through the agent:

```mermaid
sequenceDiagram
  participant F as Family (desk page)
  participant M as Muse (desk router)
  participant P as Place network (runs in F's browser)
  participant W as Place window (place origin)
  F->>M: "Leave a request for Ximena at Xochimilco"
  M-->>F: call puesto_xochimilco
  F->>F: runtime consent card (host + request)
  F->>P: load manifest, network, bridge (CORS)
  P->>M: (same router) call website_leave_request
  P->>W: open window, confirmsInWindow
  W->>W: family types contact; POST /api/requests (same origin)
  W-->>P: ok + sly_data {tracing_code, tracing_shelter}
  P-->>F: to_upstream → from_downstream (no model sees the code)
  F->>F: remember_request saves the code in localStorage
```
