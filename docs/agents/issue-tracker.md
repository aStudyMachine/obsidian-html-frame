# Issue tracker

**Local markdown** — issues live as files under `.scratch/<feature>/` in this repo.

## Why

The GitHub remote hosts the repository. The documented issue workflow uses local Markdown for `to-spec` / `to-tickets` / `triage`.

## Convention

- One directory per feature: `.scratch/<feature-slug>/`
- The spec file: `.scratch/<feature-slug>/spec.md`
- Tickets (if the `to-tickets` skill is used later): `.scratch/<feature-slug>/NNN-<slug>.md`
- Each ticket file opens with a status line: `Status: pending | in-progress | done`
- Local Markdown issues need no labels. If the project adopts GitHub Issues, update the workflow and this document together.

## Triage labels

Not applicable — the `triage` skill is not installed and local markdown needs no label vocabulary.

If a GitHub tracker is adopted later, the canonical five labels are:
`needs-triage`, `needs-info`, `ready-for-agent`, `ready-for-human`, `wontfix`.
