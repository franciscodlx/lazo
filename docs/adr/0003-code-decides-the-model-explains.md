# 0003 — Code decides who matches; models only explain

- Status: Accepted
- Date: 2026-12-21

## Context

Names on disaster lists are written fast, by ear, often by hand: "Lupe Hernandes, ~68" for
"María Guadalupe Hernández López, 67". A language model is good at reading such a list and at
talking with a frightened family, but it must not be the one that says "she is here": its output
varies, can be steered by text in a partner's answer, and cannot be audited afterwards.

## Decision

- **`@lazo/match`** is a pure, deterministic, dependency-free library that compares a
  description with a list entry. It handles Spanish two-surname names, particles ("de la Cruz"),
  record abbreviations ("Ma.", "Gpe."), nicknames ("Lupe" ~ "Guadalupe", "Pepe" ~ "José"),
  Spanish phonetics ("Ximena" ~ "Jimena", "Báez" ~ "Vaes"), handwriting slips, and estimated
  ages (stricter for children: a father and son with the same name never match).
- Results are **explainable**: a band (`strong`, `possible`, `none`), a score and reason codes
  (`given_nickname`, `surname_exact`, `age_consistent`…). Agents translate codes into words; they
  never compute or change them.
- `strong` needs corroboration (consistent age or hometown) and no initials.
- **Anti-enumeration**: a search must name one person (a full given name and a surname, not
  initials); at most two candidates come back.
- The library is published for the community: any tracing tool can reuse it.

## Consequences

- The nickname table is data, extended by pull request.
- Matching quality is measured by tests with real-world spelling cases; new cases become tests.
