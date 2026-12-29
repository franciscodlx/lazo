# 0022 — A published demo access for judges

- Status: Accepted
- Date: 2026-12-29

## Context

Judges can search, leave a request and check its code from any browser. The other half of Lazo is
the staff side: the request reaches the place, staff go and ask the person, and the person decides on
their own screen. That half needs the place's staff passcode, so until now judges could only see it in
the video. Publishing the real passcode would let anyone close the emergency, rewrite the place's
public facts, change the fictional people the demo relies on, or spend the site's AI credit.

## Decision

1. **A second passcode, `STAFF_DEMO_PASSCODE`, opens a "demo" session.** It is optional, exists only
   next to a real `STAFF_PASSCODE`, and never equals it. In production it needs 12+ characters
   (`productionProblems`). It is meant to be published, in the README and the Devpost text.
2. **The server decides what demo may do**, not the page. A demo session gets `403 not_in_demo` for:
   correcting a person (`PUT /residents/:id`), changing presence, changing the place's facts, closing
   the emergency, and every intake that may call a model (photo, voice, text, transcribe). It may
   register new people, see the queue, go and ask, record the person's decision, close a request, and
   read the change log. The list is `DEMO_REFUSED` in `presentation/http/app.ts`, tested route by route.
3. **Demo sessions last 2 hours** (staff: 12). Sign-ins and every change are in the hash-chained change
   log like any other (ADR 0014), so misuse is visible.
4. **The console says so.** `GET /api/staff/session` returns `demo: true`; the console shows a bilingual
   notice and hides what the server would refuse.

## Consequences

- Judges can run the whole story from the video, on production, in English or Spanish.
- Anyone who reads the README can add fictional people or answer requests at the demo places. That is
  acceptable for a demo with fictional people, and the data expires with the place's retention. A real
  place leaves `STAFF_DEMO_PASSCODE` empty (the default), and nothing changes for it.
- Tests: `presentation.test.ts` (roles, expiry), `http.test.ts` (each refused route, real passcode
  unaffected), `config.test.ts`, `e2e/demo-access.spec.ts` (notice and hidden panels, both languages).
