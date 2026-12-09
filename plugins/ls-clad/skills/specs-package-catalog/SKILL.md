---
name: specs-package-catalog
description: Find SPECS packages and their workflow skills before writing custom code. Use for package discovery, including anchors, commerce, face/body effects, cloud, hardware, and media.
user-invocable: true
argument-hint: capability or package name
---
<!--
Copyright 2026 Specs Inc.
SPDX-License-Identifier: Apache-2.0
-->

# Package discovery

The catalog indexes packages; workflow skills guide integration; the installed
package README and linked `Docs/` own its version-specific implementation.

## Master router

[`references/package-router.md`](references/package-router.md) lists every package
in one line: what it is for and which skill routes to it (`direct` = no primary
workflow; use `ensure-package-installed`). It is generated from `catalog.json`;
scan it first, then confirm with `find_packages.py` or the catalog entry. Each
capability has one owner: the routed workflow skill, or the installed package
docs for `direct` packages. Do not restate package APIs in other skills; route.

## Examples companions

Several packages ship no example scripts of their own; their working examples
live in a companion package (`examples_package` in the catalog, the `Examples`
column of the router): InteractionKit and UIKit in `InteractionKitExamples`,
SupabaseClient in `SnapCloudExamples`, AuthKit in `AuthKitExamples`, FaceMesh
in `FaceMeshExamples`. Installing the base package does not install the
companion. In a build, the planner selects a companion only for a composition
or wired flow the request asks for ([specs-plan-experience](../specs-plan-experience/SKILL.md)),
and nothing later adds one. Outside a build, ensure and read the companion
through `ensure-package-installed` before writing such a pattern yourself. A
companion's catalog description is never grounds to reject it unread.

## Find and route

Search every capability you need in **one** call (standard library only):

```bash
python3 <this skill>/tools/find_packages.py --query "UI panel" --query "hand interaction" --query "persistent anchors"
```

Each query returns at most five candidates. Match their `use_when` to the
request; a lexical match is a candidate, not a verdict. If nothing fits, retry
once with a nearby term. Do not read the tools, schemas or the whole
`catalog.json` to learn the contract; this section is the contract.

**Planning:** put the chosen package **names** in `script_plan.packages`
(for example `["UIKit", "InteractionKit"]`, or `[]`): only packages whose API a
planned script uses directly (a dependency UIKit brings is not listed for
UIKit's sake). Include a selected package's `examples_package` only when the
request asks for a composition or wired flow that companion lists (a swipeable
card deck or gallery adds `InteractionKitExamples`; a global leaderboard adds
`SnapCloudExamples`); `validate_handoff.py` names an implied companion the plan
left out, as information for the build report, not as a package to add. Read only
the chosen workflow's selection/design constraints. Do not install, validate or
claim an installed version; the orchestrator validates the names and installs.
See [the handoff contract](references/handoff.md).

**Implementation:** load the package's `workflow_skill` when non-null; it owns
the integration and calls
[ensure-package-installed](../ensure-package-installed/SKILL.md). With a null
workflow, call the installer directly and follow its **Package documentation
handoff**. A null workflow does not mean the package is unsupported.

## Maintain

Rebuild with `tools/build_catalog.py --root <package checkout>` (repeat `--root`
for frameworks); it writes `catalog.json` and the router table. `--check` fails
when either is stale; `--table-only [--check]` needs no checkout. Only public
packages are catalogued; `_internal`/`_hidden` folders are skipped. Applicability
and related links come from package READMEs; `companions` mirror each package's
`package_dependencies.json` for display only (the installer resolves dependencies). CLAD owns primary
workflow selection and the examples companions (`examples`) in
[`workflows.json`](workflows.json). Package docs remain authoritative for the
installed revision.
