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
