# Issue tracker

**Local markdown** — specs and tickets live as files under `.scratch/<feature>/` in this repo. GitHub hosts the repository and public issues; the documented spec/ticket workflow uses local Markdown.

## Convention

- One directory per feature: `.scratch/<feature-slug>/`
- The spec file: `.scratch/<feature-slug>/spec.md`
- Tickets (if the `to-tickets` skill is used later): `.scratch/<feature-slug>/NNN-<slug>.md`
- Each ticket file opens with a status line: `Status: pending | in-progress | done`
- Active specs describe current or upcoming behavior. Historical specs keep only a short header and link to the docs that supersede them: current behavior in `README*.md`, stable decisions in `docs/adr/`, reusable lessons in `docs/agent-lessons.md`. Full historical text stays retrievable from Git history.

## Triage labels

Local Markdown needs no label vocabulary. If a GitHub issue tracker is adopted later, the canonical labels are `needs-triage`, `needs-info`, `ready-for-agent`, `ready-for-human`, `wontfix`.
