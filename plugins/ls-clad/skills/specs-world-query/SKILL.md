---
name: specs-world-query
description: Choose and verify custom SPECS surface queries with WorldQueryHit or engine World Query. Route guided placement to Surface Placement.
user-invocable: false
paths: "**/*.ts"
---
<!--
Copyright 2026 Specs Inc.
SPDX-License-Identifier: Apache-2.0
-->

# World Query — Surface Placement on Specs

Use this skill to pick a surface-placement capability and to apply the
version-independent footguns. Do not use it as an API reference: the World
Query Module's members live in the project's installed `StudioLib.d.ts`, and
package APIs live in the installed package docs.

Load `/lens-api` for generic Lens TypeScript lifecycle and events, and
`/specs-interaction-recipes` for custom placement input.
For the guided `SurfacePlacement` package workflow, invoke
[ensure-package-installed](../ensure-package-installed/SKILL.md) and follow its
**Package documentation handoff**. This skill owns custom surface queries and
capability selection.

## Select the capability

| The experience needs… | Use |
|---|---|
| Guided placement on a floor, table, wall or near the hand | `SurfacePlacement` package through the documentation handoff below |
| A cursor that follows a hand/controller ray over surfaces, semantic labels, and copy-on-release | `WorldQueryHit` package (reference implementation to copy and trim) |
| Custom, continuous hit tests that drive your own logic | World Query Module (engine API) directly |
| Precise mesh raycasts | World mesh hit testing on `DeviceTracking` |
| Physics raycasts against scene colliders | `Physics` probes |
| Raw depth at a screen point | Depth texture sampling |

Neither package anchors or persists content across sessions. For published
scans, route persistence to [Custom Locations](../specs-custom-locations/SKILL.md).

## Load the installed package contract

Invoke [ensure-package-installed](../ensure-package-installed/SKILL.md) for
the selected surface-placement package and follow its **Package documentation handoff** and evidence
contract. Load only topics needed by the selected capability.

## Use the World Query Module directly

Get the module with `require("LensStudio:WorldQueryModule")` and read the
`HitTestSession`, `HitTestSessionOptions`, and `WorldQueryHitTestResult`
declarations in the installed `StudioLib.d.ts` before writing code.

- **Start the session before hit testing.** Depth computation runs only after
  `start()`; a session that was never started returns nothing.
- **Configure options before creating the session.** Changing options later
  does not affect an existing session.
- **Treat a `null` result as normal.** The depth map covers only the camera's
  field of view; a ray outside it, or a lost hand, returns no hit. Hide the
  cursor on `null` and never place at a stale last position.
- **Results update at a low rate.** Use hit tests for static or slow surfaces,
  not for tracking fast-moving objects; smooth the cursor if it jitters.
- **Semantic classification requires Experimental APIs** enabled in Project
  Settings. Treat a classification as a hint, not placement permission.
- **Orient to the surface normal with a horizontal fallback.** When the normal
  is nearly parallel to world up, the cross product with up degenerates; pick a
  fixed forward for floors and tables.
- **Never hit-test or place while the ray targets UI.** Gate placement on the
  interactor not targeting an Interactable so a pinch on a button does not also
  drop an object behind the panel.
- **Lens Studio Preview returns no World Query hits.** Verify startup, logs,
  and UI in Preview; verify acquisition, cursor, and placement on device.

## Design guidance

- Show a visible cursor or reticle aligned to the surface before confirming.
- Confirm placement with an explicit, recoverable action and offer a reset.
- Keep UI panels out of the line of sight to the surfaces users point at.
- Place content world-anchored on the surface; do not re-parent it to the head.

## Verify

1. Real type-check passes, with every package import resolving in the installed
   package.
2. Preview starts with no lens-script errors and nothing renders at the user's
   origin.
3. On device: the cursor follows floor, wall, and table aligned to the normal;
   confirming places content at the cursor pose; looking away or losing the
   hand and then confirming places nothing.

Report `package_doc_provenance` (installed version, docs read,
`installed_source_checked`, `documentation_gaps`) for each package used, in the
installer’s evidence contract.
