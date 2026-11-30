# Codex behaviour for OnboardIQ

Read [architecture.md](architecture.md) for the path ownership map, [todo.md](todo.md) for work packages and [docs/02-design.md](docs/02-design.md) for the product contract. These ownership rules apply to Codex-assisted edits as well as manual edits.

## Before editing

1. Identify the team member requesting the work and their task. Use their explicit assignment or ask if the requester is unclear. Branch names and Git author configuration alone do not establish authority.
2. Inspect the working tree and map the requested changes to owned paths. Read neighbouring modules and contracts as needed. Preserve uncommitted work.
3. Edit only paths assigned to that team member. This includes tests, docs, dependency and lockfile changes, migrations, renames, generated files and formatting. Apply the same rule to scripts, generators and any delegated work.
4. If a change crosses ownership, implement the independently valid part inside the requester's paths when possible. Give the other owner a handoff with the file, failing case, expected behaviour and any contract proposal. Shared changes go to the shared path owner. Each owner implements their part on their branch.

## Implementation rules

- Keep React features scoped by role. Use the shared API client and public module entry points. Keep comparison pure and route workflow writes through the applications service.
- Use the agreed Stage 2 HTTP paths, roles and workflow statuses. Coordinate any shared contract changes through Rajan and the affected owners before changing consumers. Keep test fixtures aligned with the API.
- Preserve server-side role checks, resource ownership, version checks and transaction boundaries. A new revision invalidates prior analysis for decisions. Tenant-like isolation in the demo comes from customer ownership and reviewer roles.
- Send only bounded synthetic document text to the model. Validate its shape and source evidence and enforce deterministic rules before any transition. Present mock output as mock. Use synthetic fixtures and keep secrets and raw model payloads out of Git and routine logs.
- Run the relevant module checks and an integration check when the normal entry point changes. Read the final diff and list any skipped tests. Revert only unintended changes made in your own current task. Report existing changes in other owners' paths without editing them.
- Keep commits and PRs scoped to one owner's paths. Obtain ordinary peer review before merging into `main`. For a cross-module change, use linked owner-authored PRs and agree on merge order. Only publish or retag when the current request authorises that action.

## Review and repository enforcement

A reviewer may suggest changes anywhere. The assigned path owner writes the fix. Reject merge requests with edits outside the author's assigned scope until the changes are split or the team explicitly reassigns ownership in the path map. This rule also applies when an integration test reports a fault in another module.

Rajan owns any future branch-protection or PR-check configuration. GitHub CODEOWNERS can request or require review and is useful as a review aid. This project's exclusive-write rule concerns **who authored the change**. If the team wants a machine-enforced merge gate, use a required PR check that verifies changed paths against a maintained GitHub-handle map and requires owner-authored PRs. The current Markdown policy requires the team to apply it during review.

[GitHub code owner behaviour](https://docs.github.com/en/repositories/managing-your-repositorys-settings-and-features/customizing-your-repository/about-code-owners)
