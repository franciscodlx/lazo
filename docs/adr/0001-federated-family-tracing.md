# 0001 — Family tracing as a federation of agentic websites

- Status: Accepted
- Date: 2026-12-21

## Context

After an earthquake, a flood or a fire, people end up in dozens of places at once: municipal
shelters, schools, churches, hospitals, field posts. Each one keeps its own list, on paper, in a
spreadsheet or in a Facebook post. Families phone place after place, or post photos and names on
social media. Three failures repeat in every disaster:

1. **The information is scattered.** No family can ask every place, and most places cannot
   answer the phone. Google Person Finder, the one widely used registry, was shut down in 2019.
2. **Public lists put people at risk.** Names, ages and locations posted openly expose
   unaccompanied children, people fleeing violence and anyone a predator wants to find.
3. **Scammers fill the gap.** "We have your mother, send money for her transfer" calls follow
   every major disaster, because a family cannot tell a real shelter from an impostor.

The Open Agentic Web challenge asks for agents that live on ordinary websites, are found and
called across origins, and run in the visitor's browser without a central platform.

## Decision

Build **Lazo** ("tie, bond" in Spanish), two kinds of open agentic websites that follow the
challenge's MVP Profile 0.3:

- **Shelter sites** (the _Shelter Kit_): each shelter, hospital or field post publishes its own
  agent network. Its list never leaves its own server. It answers one question for any caller:
  "may the person I describe be here?", and takes requests that its staff relay to the person.
- **The family desk**: a site where a family describes, in their own words and language, who
  they are looking for. Its agents ask every shelter site, each after a consent card, and keep
  the family's search and codes in the family's browser.

There is no central registry to shut down, sell or breach. A new shelter joins by publishing
its files; any other agentic website (a newspaper, a city portal, a church site) can call the
same shelter networks.

## Consequences

- Federation is the point of the design, not decoration: it is why an open agentic web fits this
  problem better than a platform.
- Each shelter must run a small server for its private list. The Shelter Kit makes that one
  command, and works on one homelab machine for many shelters (one origin each).
- The browser runtime allows at most four partner calls per message (see the vendored
  `references/linking.md`), so a sweep across many shelters is done by code behind a single
  consent card, not by the model (see ADR 0005).
