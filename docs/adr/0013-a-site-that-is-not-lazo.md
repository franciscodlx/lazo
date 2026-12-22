# 0013 — A site that is not Lazo: open places, found through a public directory

- Status: Accepted
- Date: 2026-12-22

## Context

Lazo's claim is that each place is an open agentic website, not a module of Lazo. Until now only
Lazo's own desk called the places, so nothing showed that a stranger's site could use them. The
spec (§3.2, §7) asks for networks other sites can call, with no central registry; discovery,
"registries and search" and "identity and reputation" are left to the community.

After a disaster, the second most common question, after "where is my family?", is "what can I
bring, and where?". Today the answer is scattered over social media posts that go stale within
hours, and places are flooded with things they asked people not to bring.

## Decision

1. **Ayuda CDMX** (`apps/portal`, `lazo-ayuda.franciscodlx.dev`): a fictional city relief portal,
   built as if by someone else, with its own network (`ayuda_cdmx` + `giving_guide`) and its own
   page that works with no model. It never searches for people; it links to the desk for that.
2. **Discovery through the desk's public directory.** The page reads
   `<desk>/directory.json` (CORS `*`) to learn the places, then contacts only those its operator
   approved (`sites/<name>.json`: origin and network must both match). Places listed by Lazo but not
   approved are shown and never contacted: a directory can grow faster than a portal's review, and
   the CSP and `allowed_peers` are static. If the directory is unreachable, the page falls back to
   its approved list and says so.
3. **Code decides what is needed.** `site/src/lib/needs.ts` groups free-text needs (English or
   Spanish) into relief categories by folded words and plurals only (never longer words: "water" is
   not "waterproof", "pila" is not "pilar"), keeps each place's own words, warns with a place's exact
   "do not bring" rule, and marks lists older than 24 h as possibly out of date. The agent repeats
   these results; it does not decide them.
4. **Partners for everything else.** Hours, services or any question about one place go to that
   place's own network as a partner tool, behind the runtime's consent card, using the read actions
   the place's bridge already shares with every site (`get_shelter_info`, `check_person`). No place
   changed for this: that is the point.
5. **The portal is callable too.** Its bridge shares `needs_board` and `where_to_bring` (read-only)
   with every site, so a newspaper or volunteer group can call `ayuda_cdmx`.
6. **Nothing breaks the board.** Each place is read at once with an 8 s timeout; slow or invalid
   places are named apart and the rest still shows. Reads are cached for a minute.

## Consequences

- Lazo now shows, live, the spec's composition: a third-party site → Lazo's directory → each place's
  network, in the visitor's browser, with no server of Lazo's in the path.
- A new portal for another city needs only a config file; the places need nothing.
- Needs are unsigned public facts read over https from pinned origins. Signing public facts is left
  to key rotation work (ADR 0014).
- Found while testing this site with a real model: a visitor who stopped a streaming answer
  crashed the whole server (`.pipe()` without an error handler in `@lazo/llm-proxy`). Fixed with
  `stream/promises.pipeline`, with a test that fails on the old code; it affected every Lazo site.
