# 0002 — The person who is sought decides

- Status: Accepted
- Date: 2026-12-21

## Context

The Restoring Family Links principles of the Red Cross and Red Crescent Movement put the sought
person's wishes first: some people do not want to be found (by an abusive partner, by a creditor,
by a family they left). Children are a special case: reuniting a child with an adult who claims
to be a parent without verification is how trafficking starts.

A tracing system leaks presence in subtle ways: a "possible match" answer, a status that says
"we are asking someone", or a request that is visibly declined all tell the searcher that the
person is there.

## Decision

1. **Findability is the resident's choice**, asked at intake and changeable any time:
   `open` (a search may be told "someone here may be the person"), `ask_first` (default: searches
   are never told; requests are relayed) and `hidden` (never matched, never relayed).
2. **Children are never disclosed.** Anyone who may be under 18 is `ask_first` whatever was
   chosen, and their requests go through staff.
3. **Only present, open adults are disclosed.** Transferred or departed people are relayed.
4. **"Ask first" looks exactly like "nobody here"** to a search (tested: same answer object).
5. **The family sees coarse states only:** `waiting`, `reply`, `safe` or `closed`. "Staff are
   asking someone" shows as `waiting`; "declined" shows as `closed`, like "not here".
6. **The person chooses what to share:** a reply (phone, message, meeting point), only "I am
   safe", or nothing.
7. **Answers carry no identifiers:** a match returns an opaque reference that expires in 24
   hours, at most two per search, never a name, photo, bed or room.

## Consequences

- A family may wait without knowing that their relative is safe but chose silence. That is the
  person's right; the `safe` option exists so that many people can choose something in between.
- Staff do the final match by talking to the person: the system suggests, people decide.
