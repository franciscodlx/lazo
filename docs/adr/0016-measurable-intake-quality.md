# 0016 — Measurable intake quality: evals with a gate

- Status: Accepted
- Date: 2026-12-22

## Context

Staff register people from what a reader drafts (ADR 0010): Meta Muse for photos and voice, rules
for typed lists and spreadsheets. A reader that drops a row hides a person; one that invents a row,
or "corrects" Hernandes to Hernández, or guesses a sex, can block or fake a match. "It worked on the
sample" is not enough to change a prompt or a model.

## Decision

1. **A dataset in the repo** (`apps/shelter/evals/intake/cases.json`): typed lists, an Excel paste,
   photos of lists (clean, ages in words, a ruled table, record abbreviations), voice notes, and two
   cases that are not lists (a notice, typed and photographed). Expected rows say only what the input
   says: surnames written by ear are marked `asWritten`; a voice note that never says someone's sex
   expects none. People are fictional; images and voices are synthetic
   (`scripts/make-intake-inputs.mjs`: handwriting fonts, the Mac's Spanish voices), and the report
   says so.
2. **Scored by code** (`evals/score.ts`), through the same `ReadIntake` and `draftToPerson` staff
   use: rows found, rows not invented, each field, spelling kept, "not a list" right. Ages are right
   when they overlap what was written and are at most 12 years wide.
3. **A gate** (`evals/run.ts`): floors per reader, and no drop against the committed baseline beyond
   a tolerance (0 for rules, 0.05 for Muse, which is not deterministic). A metric with nothing to
   measure is _skipped_, never _passed_; the rules and Muse rows are never compared (different cases).
4. **Where it runs**: the rules reader in every `pnpm check` (free, deterministic,
   `test/unit/intake-evals.test.ts`); Muse by hand, `evals:intake --reader muse`, before changing a
   prompt, a model or the reader (about 13 calls). `--promote` rewrites the baseline and
   `docs/EVALS.md`.

## Consequences

- The first run found three real defects in the rules reader (a lone "M" landing in the hometown,
  "Ma." dropped from a given name, a notice read as a person), now fixed with tests. Lists can say
  which convention they use: F/M lists read a lone M as male, H/M lists as _mujer_, otherwise unknown.
- Muse on this set: every row found, none invented, spelling kept, 99.5 % of fields; its one miss is
  a speech-recognition error ("Coyoacán" heard as "Culiacán").
- The set is small and synthetic: it guards against regressions, it does not measure real handwriting.
  Real lists, with consent, are the next cases to add.
