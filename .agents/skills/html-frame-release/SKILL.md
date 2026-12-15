---
name: html-frame-release
description: Prepare and verify HTML Frame releases for GitHub and the Obsidian community directory. Use when preparing a release candidate, running an Obsidian preview or formal review, publishing or auditing release assets, or fixing a failed release check in this repository.
---

# Release HTML Frame

Read the repository's [AGENTS.md](../../../AGENTS.md) and [release runbook](../../../docs/obsidian-community-release.md). Confirm the target version and which remote actions the user has authorized. Check the current branch, GitHub release state, and the Obsidian entry before choosing a starting point.

1. Prepare version metadata and the bilingual notes on `dev`. Run `npm run release:check`, the clean build and unit checks, the strict Windows desktop E2E suite, and the official Obsidian ESLint precheck (the portal rejects `eslint-disable` for `obsidianmd/*` rules). Use the runbook for commands and expected evidence.
2. Use `bsk` in the user's logged-in Chrome for the community portal. If an entry offers `Review branch`, scan the exact candidate SHA and check for `Completed` with zero errors. If this is the first entry, follow the initial GitHub Release and `New plugin` sequence in the runbook.
3. Confirm the release commit contains the accepted candidate. On `main`, dry-run the workflow and compare the local and CI SHA-256 values. Use the dry run's full commit SHA and checksum-manifest digest when dispatching an authorized publish run. Verify the tag target, bilingual public body, three downloaded assets, and their attestations before continuing to the portal.
4. Verify the formal report for the target version and the build verification result. Check the public listing once it updates or complete an authorized Publish action if the portal requires it. Run `npm run release:verify-install -- <version>` for Browse installation in a disposable desktop vault. If Browse is still waiting for directory sync, add `--host-install` to verify the official download and record Browse as pending. Record the installed version and the route tested.

For a release-notes-only correction, follow the runbook's body edit procedure and verify the original tag and assets. For failures, use the [release lessons](../../../docs/agent-lessons.md#5-github-发版) before retrying. Report the version, release commit, workflow and release links, formal review, and observed installation result.
