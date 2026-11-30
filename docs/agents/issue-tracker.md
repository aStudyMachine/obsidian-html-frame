# Issue tracker

**Local markdown** — issues live as files under `.scratch/<feature>/` in this repo.

## Why

This repo has no remote yet. `to-spec` / `to-tickets` / `triage` write here until a remote exists.

## Convention

- One directory per feature: `.scratch/<feature-slug>/`
- The spec file: `.scratch/<feature-slug>/spec.md`
- Tickets (if the `to-tickets` skill is used later): `.scratch/<feature-slug>/NNN-<slug>.md`
- Each ticket file opens with a status line: `Status: pending | in-progress | done`
- No labels are needed for local markdown. When a GitHub remote is added, move these to GitHub Issues and switch this file to the GitHub template.

## Triage labels

Not applicable — the `triage` skill is not installed and local markdown needs no label vocabulary.

If a GitHub tracker is adopted later, the canonical five labels are:
`needs-triage`, `needs-info`, `ready-for-agent`, `ready-for-human`, `wontfix`.
