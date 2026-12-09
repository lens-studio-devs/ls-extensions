---
name: specs-leaf-write-scenarios
user-invocable: true
description: >-
  Write LEAF integration test scenarios for Lens Studio Lenses — analyze the
  project, author scenarios, register them, and attach to the scene. Use when
  asked to write tests, add tests, create test scenarios, or add LEAF scenarios.
---
<!--
Copyright 2026 Specs Inc.
SPDX-License-Identifier: Apache-2.0
-->

# LEAF Scenario Authoring

Router for authoring Leaf tests. The installed Leaf package owns its API:
imports, the scenario and index shape, interactors, assertions, waiting,
parameters, diagnostics, and examples. This skill owns the workflow around it:
scene discovery, which scenarios to write, and the authoring rules that keep a
passing test meaningful. It is not an API reference; never write Leaf code from
memory.

> **Prefer the `live-lens-tester`** for end-to-end LEAF workflows. The agent runs this skill in the correct order (install, author, run). This skill can also be run standalone for authoring-only tasks.

## Prerequisites

- **Lens Studio MCP server** — scene graph manipulation, package installation, compilation, file operations, and runtime inspection.
- The **Lens project root** is the directory containing the `.esproj` file.

## Phase 1 — Package docs (always first)

1. Run [`/specs-leaf-install-packages`](../specs-leaf-install-packages/SKILL.md). It installs or verifies `Leaf`, reports its companions, and returns the installed version and README.
2. Follow `ensure-package-installed`'s **Package documentation handoff** for Leaf: read the installed README in full, then the topics it links for what you are writing (API status before reusing an older example; connected runs only for multi-participant tests).
3. Re-read the topic you are implementing immediately before writing or editing a scenario and again after context compaction.
4. Missing or insufficient docs go through that handoff's gap procedure. Never fill a gap from remembered Leaf APIs.
5. Search the project for an existing scenario index and existing scenario classes. If one exists, append to it; never remove or replace existing entries.

## Phase 2 — Scene exploration (Lens Studio tools)

Build a **scene snapshot** before writing assertions. If Lens Studio MCP tools are unavailable, skip with a warning that `expect()` values must be verified manually.

1. **Query the scene** — inspect the scene hierarchy for objects, components, properties, and enabled state. Record the **exact** names of every scene object you plan to reference in tests.
2. **Search Lens scripts** — grep for `Interactable`, `Text`, `Image`, and other component references to understand interactions.
3. **Read Lens scripts** — understand interaction flows, state changes, and UI updates. Pay attention to initial state (starting coins, default visibility, etc.) and how state changes propagate.
4. **Compile and check logs** — look for runtime warnings or errors that reveal expected behavior.
5. **Check for deferred construction.** If the Lens builds its scene or UI from a delayed callback after `onAwake`, its interactables do not exist at scenario start. Wait for a concrete condition with the package's polling wait, not a fixed sleep (see the cheat sheet).

Summarize as a table: `object_name | component | property | expected_value`.

**Every scene object name you use in Phase 3 must appear in this table.** If you cannot confirm an object exists via scene-graphql or by reading the Lens source, do not use it in a test — add a `// TODO: verify object name` comment instead.

## Phase 3 — Test authoring

Write scenarios from the installed **examples** and **components** topics; use exact names from Phase 2.

### Choose the interactor by what the test must prove

| Test goal | Interactor family (names and imports from the installed docs) |
|---|---|
| Functional or logic flow; you do not care how the user reaches the control | the scripted interactor |
| Gestures, screen-space hand placement, palm menus, or two-hand manipulation | the simulated hand interactors (single and two-hand) |
| A real user can physically reach and operate the UI | the inverse-kinematics body interactor |

**Add at least one inverse-kinematics scenario for any reach-sensitive UI** (buttons, panels, sliders the user must touch). The other interactors assume the control is already reachable, so only this one doubles as a reachability check. A reach that fails to converge, routes through the far-field ray, or ends the run with a recorded diagnostic is a real finding about the Lens UI. Surface it; never switch to the scripted interactor to make the test pass (see the installed diagnostics topic).

### Scenario rules

- One scenario per focused interaction flow. Cover the primary interaction loop, state changes visible in the HUD, and any error or guard paths.
- **Use relative/delta assertions** for any numeric or stateful value (coins, scores, counts). Read the value before the interaction, then assert the expected change. Scenarios share live Lens state, so never assert an absolute starting value.
- **Fill `expect()` only with observed values** from Phase 2. Never guess.
- **Never invent scene object names.** Every lookup name must come from the Phase 2 table. A guessed name is a guessed test.
- **Put a repeated action in a custom interactor** when it appears in two or more scenarios (for example `tapButton(name)`), built on the interactor family you chose; follow the installed examples for how to subclass.
- **Path-driven requests.** When the user gives a path such as "Open Settings -> Tap Theme -> Select Dark mode": parse it into ordered steps, discover the interactables and object names each step needs, generate one scenario with an action and an assertion per step, and extend the custom interactor with any missing action. If a name cannot be determined, generate with a placeholder and a `// TODO` comment.
- To tap an item inside a scroll container, see [scroll recipe](references/scroll-recipe.md).
- Do **not** modify the user's Lens code to make a test work. If a lookup fails, fix the test's lookup strategy; do not rename objects in the Lens.
- Do **not** overwrite or downgrade Leaf or InteractionKit unless the user explicitly asks.

Write or update the scenario index so every new scenario is registered, following the installed docs.

## Phase 4 — Attach the index to the scene (MCP bootstrap)

The installed docs say where the index component must live; the scene wiring is MCP work:

1. Create a root SceneObject named "LeafIndex" (skip if one exists and is enabled).
2. Find the index script asset UUID.
3. Add a ScriptComponent to the object and set `scriptAsset` to that UUID.
4. Compile and verify a clean build.

## Verification

A pass proves only that no assertion threw and no error diagnostic fired. Before reporting done:

1. Compile with no TypeScript errors, and without `as any` or private-field access.
2. Confirm the scenario ids are listed by the LEAF panel or by the package's scenario listing.
3. Run the scenarios with [`/specs-leaf-run-in-preview`](../specs-leaf-run-in-preview/SKILL.md).
4. Check every asserted value against an observation from Phase 2, and every object name against the scene.

Return `package_doc_provenance` for Leaf (installed version, docs read, gaps) with the authoring result.

## References

- [Scroll recipe](references/scroll-recipe.md) — tapping an item inside a scroll container
