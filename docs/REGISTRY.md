# Listing Lazo in the agentic websites registry

The challenge's list (`docs/agentic_websites.md` in cognizant-ai-labs/agentic-web) takes pull
requests. These are the rows to add (same columns as the table: URL, Name, Description, DevPost
Team, Agent URL). Opening the PR publishes them: do it from your GitHub account.

```markdown
|https://lazo.franciscodlx.dev/|Lazo family desk| Reconnects families after disasters without a central registry. Describe the person once, in any language, typed or spoken: after one consent card that names every place and what it receives, the page asks every shelter, hospital and field post in its pinned directory and checks each Ed25519-signed answer by code; a deterministic matcher handles two surnames, nicknames and misspellings ("Jimena Vaes Kiroz" for Ximena Báez Quiroz) and explains why. Its agent leaves requests through each place's own network, in the place's own window, so the family's contact never reaches a model. Spanish and English; Meta Muse paid by the site, or bring your own key.| {{DEVPOST_TEAM}} | [Link](https://lazo.franciscodlx.dev/lazo_desk.network.json) |
|https://lazo-albergue-norte.franciscodlx.dev/|Albergue Deportivo Norte (Lazo Shelter Kit)| A fictional shelter's agentic site: anyone can ask whether a person may be here and get a signed answer that never names anyone, and that looks like "nobody here" when the person chose to be asked first or is a child. Families leave requests in the shelter's own window; the person found decides whether to answer. Callable by peers: its bridge shares `check_person` and `get_shelter_info` with every site.| {{DEVPOST_TEAM}} | [Link](https://lazo-albergue-norte.franciscodlx.dev/albergue_norte.network.json) |
|https://lazo-hospital-sur.franciscodlx.dev/|Hospital Comunitario Sur (Lazo Shelter Kit)| A fictional hospital's family desk on the Lazo Shelter Kit: signed, privacy-preserving answers about who may be here, requests the patient decides whether to answer. Callable by peers.| {{DEVPOST_TEAM}} | [Link](https://lazo-hospital-sur.franciscodlx.dev/hospital_sur.network.json) |
|https://lazo-puesto-xochimilco.franciscodlx.dev/|Puesto de Socorro Xochimilco (Lazo Shelter Kit)| A fictional field post on the Lazo Shelter Kit; staff register arrivals from a photo of a paper list or a voice note, and the person found decides on a bilingual screen. Callable by peers.| {{DEVPOST_TEAM}} | [Link](https://lazo-puesto-xochimilco.franciscodlx.dev/puesto_xochimilco.network.json) |
|https://lazo-ayuda.franciscodlx.dev/|Ayuda CDMX (example built on Lazo's open places)| A fictional city relief portal that is not Lazo: it finds shelters, hospitals and field posts through Lazo's public directory, reads what each needs today from its own site, groups needs in Spanish and English by code, and repeats each place's own "please don't bring" rule. Its assistant asks any place's own network directly; its bridge shares `needs_board` and `where_to_bring` with every site.| {{DEVPOST_TEAM}} | [Link](https://lazo-ayuda.franciscodlx.dev/ayuda_cdmx.network.json) |
```

## The NANDA Index (ADR 0018)

Each site publishes its AgentFacts. Registering them in the NANDA Index publishes them: do it from
your own account.

Done on 2026-12-24 at https://nandaindex.org (personal entry, handle `lazo`, card check: valid):

- Catalog URL: https://lazo.franciscodlx.dev/.well-known/agent.json (A2A agent card; the same card is at
  `/.well-known/agent-card.json`, and AgentFacts at `/agentfacts`, on every site).
- The index re-checks a card only when its URL or format changes: after changing the card, switch the
  entry between `/.well-known/agent.json` and `/.well-known/agent-card.json` and save.
- A personal entry is one per e-mail. Listing each place separately needs an "SMB Agent Card" entry
  per site with franciscodlx.dev verified by a DNS TXT record.
