# Package workflow handoff

## Ownership

- Catalog: discover packages by capability and select a primary workflow.
- Workflow skill: integration decisions, external tools, design, verification.
- `ensure-package-installed`: identity, installation, and documentation loading.
- Installed README and linked docs: package APIs, setup, lifecycle, examples.

Keep package implementation in its installed docs. Keep one primary workflow
per package in `workflows.json`; surrounding skills remain optional references.

## Plan to implementation

`script_plan.packages` is a list of selected package **names** from the catalog
(for example `["UIKit", "InteractionKit"]`); `[]` means none. It lists only
packages whose API a planned script uses directly, and a selected package's
`examples_package` only when the request asks for a composition or wired flow
that companion lists. The planner does not copy catalog entries, install
anything, or claim an installed version. The orchestrator checks the names with
`tools/validate_handoff.py --plan <plan.json>` (unknown or duplicate names
return to planning; an implied examples companion left out is printed for the
build report: the orchestrator installs what the plan lists and adds nothing).

Before dispatching UI and scripts, the orchestrator installs each selected
package once through [ensure-package-installed](../../ensure-package-installed/SKILL.md),
which also resolves package dependencies. That is the single installation
owner; workers report a missing package instead of installing. Standalone
workflows own their own installation.

After installing, the orchestrator collects the selected packages' entry docs
once, with one `collect-package-docs.ts` call
([one read per build](../../ensure-package-installed/SKILL.md#one-read-per-build)):
per package, the installed version, a project-local file holding that version's
README and cheat sheet, and the names of its other topics. It then hands each
step **only the entries for the packages that step uses** as `package_docs`:
the UI step gets UIKit (InteractionKit too only when a UI module needs
InteractionKit's own API, and `InteractionKitExamples` when the plan selected it
for a UI composition); the scripts step gets the packages its non-UI files use
per the plan's module ownership, plus a selected examples companion that serves
them; the
bootstrap halves get SyncKit when it is installed and `[]` otherwise (wiring
follows the scripts step's `wiring_manifest`, not package docs); asset steps
get none. Each step reads the files it is given in its first turn, opens
another topic only through `read-package-docs.ts`, run with `ExecuteEditorCode`
(when the file points to it
or the API it needs is missing; the packed package's docs are not files a
search can find), and passes the same entries to any worker it spawns. Workers
read the files themselves; nobody pastes doc excerpts into a prompt.

A workflow skill never starts a second build or delegates back to the catalog.
Use its explicit alternatives only when the capability choice was wrong.
Existing named package tasks can invoke their workflow directly.

## Context use

Keep purpose, selection, handoff, and verification near the start of a skill.
Use short descriptions for discovery. Search the catalog and load only the
selected package topics; do not attach the full index or all package docs to
every worker. Re-read the relevant installed topic after compaction rather
than retaining copied API instructions in skills.

Claude Code's documented limits are runtime-specific: descriptions share a
listing budget; invoked skills are loaded on demand; after compaction each may
retain only its first 5,000 tokens within a combined 25,000-token skill budget.
These are retention limits, not a reason to duplicate package contracts.
Source: https://code.claude.com/docs/en/skills#skill-content-lifecycle.
