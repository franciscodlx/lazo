# 0015 — Field robustness: failures named, pages light, lists from spreadsheets, load measured

- Status: Accepted
- Date: 2026-12-22

## Context

In a disaster the network fails first, phones are old, and shelters already keep their lists in
Excel. Lazo had to show, with numbers, that it degrades gracefully and stays fast where it matters.

## Decision

1. **Every failure is named, none is hidden** (`e2e/chaos.spec.ts`). One search survives, at once, a
   place that is down, a place slower than its 8 s budget, and an answer tampered with in transit:
   each card says which, a tampered answer is never shown as a match, and the whole search finishes
   within the slowest budget. Also covered: an answer signed by another key, a captive-portal HTML
   page instead of JSON, and a busy place (429).
2. **Light pages.** Full zod, with every locale, was 95 % of each page's script. `@lazo/protocol` (the
   only package that reaches browsers) now uses `zod/mini` with the same checks; site builds are
   minified. The desk's own script went from 812 KB (132 KB gzip) to 60 KB (21 KB gzip).
3. **A performance budget, enforced** (`e2e/budget.spec.ts`): on slow 3G (400 kbit/s, 400 ms) with
   a CPU four times slower, as a phone, the desk and a shelter page are usable in under 6 s and the
   portal in under 8 s (measured: 3.4, 3.3 and 4.3 s, uncompressed; Cloudflare compresses in
   production), with under 80 KB of our own script. The AI runtime loads after, never in the way.
4. **Lists from spreadsheets** (`rowsFromTable`). Staff open a CSV (comma, or semicolon as Spanish
   Excel saves it, with BOM and CRLF) or paste cells from Excel or Google Sheets (tabs). The header
   row names the columns in Spanish or English (Nombre, Apellido paterno, Edad, Sexo, Colonia…; a full
   name or a "surnames" column works too); unknown columns go to the note. A table is read by rules,
   never sent to a model, up to 300 rows and 40 000 characters (the route takes 96 kB). An `.xlsx`
   gets instructions to save as CSV. Registering is still the staff's choice: they review and tick.
5. **Load measured** (`pnpm load`, k6 in Docker, `loadtests/`): a place with 2000 people answers
   60 searches a second with p95 7.6 ms and no errors; one connection sending 50 a second gets exactly
   its 30 a minute and 971 refusals, while the place keeps answering health checks in ~1.5 ms.
   Limits are configurable (`LIMIT_CHECKS_PER_MINUTE`…) only so a test can raise them on its own copy.

## Consequences

- The claims "works on a bad connection" and "a place can't be enumerated" are tests, with numbers.
- Server code keeps full zod; only shared wire schemas use `zod/mini` (`z.optional(schema)` when a
  server schema wraps one).
- `pnpm load` needs Docker and is not in CI (the container smoke is); its thresholds fail the run.
