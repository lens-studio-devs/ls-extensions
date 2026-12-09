---
name: preview-inspection
description: Use when inspecting the live Lens Studio preview — querying scene state, discovering objects by component or property, reading transforms / bounds / component values, exploring the scene hierarchy, or capturing orthographic renders. Universal across Specs and Snapchat Lenses. For driving the preview with hand actions (Pinch / Hover / Drag / etc.), use the specs-preview-interaction skill instead.
---
<!--
Copyright 2026 Specs Inc.
SPDX-License-Identifier: Apache-2.0
-->

# Preview Inspection

Inspect the Lens Studio preview via `QueryRuntimeSceneTool` and `CaptureRuntimeViewTool` — see Tools below.

**Scope:** Both tools work on any Lens Studio preview — Specs or Snapchat Lenses. No InteractionKit dependency (the package has no dependencies). The companion `specs-preview-interaction` skill covers driving the scene with hand actions and is Specs-only.

## Package docs (lens-side bridge)

These tools talk to the `AiPreviewAgentInspect` package running inside the Lens. This skill owns the tool surface (GraphQL recipes, capture choices, preview routing, verification). The installed package owns the lens-side contract: how the bridge is installed and wired, the registered component readers and their properties, filter and projection semantics, capture framing, error reasons, and the removal rule. The preview tools install the package and its `AgentInspectScript` automatically, so you normally never open the docs; do so when:

- a query or capture times out (`TIMEOUT` / `NO_PREVIEW`), answers `unknown_command`, or a handler object disappears or doubles;
- you install or debug the bridge by hand;
- you need a readable property, a reader name, or an error `reason` this skill does not list.

Then invoke `/ensure-package-installed AiPreviewAgentInspect`, read the returned installed README in full, and follow its `Docs/` links (cheat sheet first; **components** for readers and wire types; **troubleshooting** for timeouts, duplicates, and empty captures). Re-read the relevant topic before acting and after context compaction, and report any documentation gap. The package is Preview-only and must not ship in a published experience; the installed cheat sheet owns that rule.

## Verification surfaces

- **Editor-time / authored** (this `.esproj` is configured correctly): `@input` bindings, `scriptAsset` UUIDs, `requireAsset` paths, asset library entries, authored components and transforms. Verified via `scene-graphql` / `asset-graphql` / Editor API (`ExecuteEditorCode`).
- **Live runtime** (the Lens actually does the right thing when it runs): resolved JS object references, runtime-spawned components (e.g. UIKit `Interactable`, runtime audio children, material clones), current property values, post-interaction state. Verified via **this skill** + `RunAndCollectLogsTool` + `CaptureRuntimeViewTool`.

This skill covers the runtime side only. Editor-side fields are **not** queryable through `QueryRuntimeSceneTool` — the runtime consumes them at instantiation and no longer carries them as data. An empty runtime response for an editor-side field means the runtime doesn't track it, not that the feature is missing. If you need to verify both sides, use both tool families in sequence.

## Tools

Both tools work against the live preview. They accept optional `previewName` (which preview — see [Preview routing](#preview-routing)) and `timeoutMs` (defaults to 5000).

| Tool | Purpose |
|------|---------|
| `QueryRuntimeSceneTool` | Unified GraphQL endpoint. Roots: `sceneObjects(filter, limit, sortBy)` for filtered walks, `sceneObject(uniqueId)` for single-object deep reads, `sceneRoots` for top-level walks, `capabilities` for live introspection. Composable AND-filters, projection-driven payloads, single round-trip per query. |
| `CaptureRuntimeViewTool` | Orthographic render of the runtime scene. **Object mode** when `uniqueIds` are passed (auto-frames the bounding box, `isolate` hides everything else). **Scene mode** otherwise (looks at `center`, ortho size from `distance`). |

`QueryRuntimeSceneTool` projection shortcuts to know about:

- **`summary`** — single JSON blob with all 7 cheap fields (`{name, uniqueId, enabled, parentName, parentUniqueId, childCount, componentTypes}`). Use instead of typing each.
- **`descendantsTree(maxDepth, enabledOnly)`** — nested JSON tree of summaries (server cap depth 5). Replaces nested `children { children { ... } }` boilerplate. `enabledOnly: true` prunes disabled subtrees.
- **`capabilities { digest }`** — one-shot JSON dump of every queryable field. The "what can I ask?" escape hatch.
- **Vec3 / Quat are JSON scalars at the leaves.** Write `transform { worldPosition }` and get `{x,y,z}`. Never write `worldPosition { x y z }` (no subselection on JSON scalars). Same for `bounds { min max center extents }`.

## Quick Reference

All scene queries go through `QueryRuntimeSceneTool` with a GraphQL string. Pass enum values without quotes; project only the fields you need.

| Step | Query | Key Argument |
|------|-------|---------------|
| Orient (top-level) | `{ sceneRoots { summary descendantsTree(maxDepth: 2) } }` | — |
| Drill into subtree | `{ sceneObject(uniqueId: "X") { summary descendantsTree(maxDepth: 3, enabledOnly: true) } }` | `uniqueId`, `maxDepth`, `enabledOnly` |
| Spatial query | `{ sceneObjects(filter: {nearPoint: {point: {x,y,z}, radius: N}}, sortBy: DISTANCE) { matches { summary distance } } }` | `nearPoint`, `radius` |
| Discover interactables | `{ sceneObjects(filter: {hasComponents: ["Interactable"], enabledOnly: true}) { matches { summary } } }` | `hasComponents`, `enabledOnly` |
| Find by type | `{ sceneObjects(filter: {hasComponents: ["Text"]}) { matches { summary } } }` | `hasComponents` |
| Find by name | `{ sceneObjects(filter: {nameContains: "Launch"}) { matches { summary } } }` | `nameContains` (case-insensitive) |
| AND multiple components | `{ sceneObjects(filter: {hasComponents: ["Interactable", "Button"]}) { matches { summary } } }` | `hasComponents` (array is AND) |
| Find by value | `{ sceneObjects(filter: {property: {componentType: "Text", propertyName: "text", operator: CONTAINS, value: "hi"}}) { matches { summary matchedProperty { value } } } }` | `property` |
| Subtree-scoped find | `{ sceneObjects(filter: {descendantOf: "<rootUid>", hasComponents: ["Text"]}) { matches { summary } } }` | `descendantOf` |
| Negative existence | `{ sceneObjects(filter: {nameContains: "X"}) { matches { summary } totalScanned } }` — assert `matches` is empty | `nameContains`, `totalScanned` |
| Read state | `{ sceneObject(uniqueId: "X") { summary transform { worldPosition worldScale } components(filter: ["Text"]) { type properties } } }` | `uniqueId`, projection |
| Get bounds | `{ sceneObject(uniqueId: "X") { bounds { min max center extents } } }` | `uniqueId` |
| Self-introspect | `{ capabilities { digest } }` | — |
| Scene view | `CaptureRuntimeViewTool(center: {x,y,z}, distance: N)` | `center`, `distance`, `viewAngle`, `detail` |
| Object view | `CaptureRuntimeViewTool(uniqueIds: ["..."])` | `uniqueIds`, `viewAngle`, `isolate`, `distance`, `detail` |

## Scene Understanding

Build a mental model of the scene by composing GraphQL queries through `QueryRuntimeSceneTool`. Cheap fields (`summary`) are always free; lazy fields (`transform`, `bounds`, `components`, `parent`, `children`) require explicit selection. See the Quick Reference table above for all query patterns.

### Synthetic component types — the InteractionKit / UIKit pattern

Many InteractionKit and UIKit behaviors aren't built-in component types — they're ScriptComponents whose script asset is named after the behavior (`Interactable`, `InteractableManipulation`, `InteractableColorFeedback`, UIKit `Button`). `componentTypes` and `presentComponents` surface those script-asset names alongside real types, and `hasComponents` matches them:

- `{ sceneObjects(filter: {hasComponents: ["Button"]}) { matches { summary } } }` — finds every UIKit `Button` in the scene
- `{ sceneObjects(filter: {hasComponents: ["Interactable", "Switch"]}) { matches { summary } } }` — AND-combine literal types with synthetics

**Caveat:** `hasComponents` matches any component, but a `property` filter needs a registered reader (the installed **components** topic lists them and their properties). To filter ScriptComponents by script-asset name, use the registered `ScriptComponent` reader: `property: { componentType: "ScriptComponent", propertyName: "scriptAsset", operator: EQUALS, value: "Button" }`. The predicate iterates all ScriptComponents on each object, so it finds Buttons regardless of script attachment order.

### Multi-component reads

An InteractionKit Interactable typically has 2-5 ScriptComponents on the same SceneObject (e.g. `Interactable` + UIKit `Button`, or `Interactable` + `InteractableAudioFeedback` + `InteractableColorFeedback`). `components { type properties }` returns **all** of them, distinguished by `properties.scriptAsset`. Don't assume one entry per type.

### Property operators

The operator names are in the installed **components** topic (pass them as enum values, no quotes). The matching semantics are not documented there, so they are kept here (verified against the package source): `CONTAINS` is a case-insensitive substring match on string values only; `GT` and `LT` compare numbers only; `EQUALS` is strict (objects compare by JSON); `EXISTS` needs no `value`.

**Type-mismatch behavior:** when an operator is used against a property of an incompatible type (e.g. `GT` against a string, `CONTAINS` against a number), the predicate **silently returns `false` for that object** rather than throwing — so the match list is empty and `filterBreakdown.afterProperty` is 0. This is by design (lets you compose filters across mixed-type readers without errors) but means an empty result doesn't necessarily indicate "no matches" — it can also mean "operator/type mismatch." If you suspect a type mismatch, use `EXISTS` first to confirm the property is present, then check its actual type via a `components { properties }` projection.

### Empty-result debugging — `filterBreakdown`

If `sceneObjects(...) { matches }` returns `[]`, project `totalScanned` and `filterBreakdown` to learn which filter culled the results:

```graphql
{ sceneObjects(filter: {...}) {
    matches { summary }
    totalScanned
    filterBreakdown { afterEnabledOnly afterNameContains afterComponent afterNearPoint afterProperty }
} }
```

Each breakdown field is `null` when the filter wasn't applied; otherwise the count of objects surviving up to that stage in cheap-first order. Reads as a funnel.

### Errors — `errors[].extensions.code`

GraphQL errors carry a stable `extensions.code` for branching:

| Code | Meaning | Recovery |
|------|---------|----------|
| `UNKNOWN_COMPONENT` | property filter targets an unregistered reader | `extensions.registered` lists valid names (also in the installed components topic) |
| `UNKNOWN_PROPERTY` | reader exists but propertyName is unknown | `extensions.availableProperties` lists what the reader exposes |
| `NOT_FOUND` | `descendantOf` uniqueId not in scene | re-query for a fresh uniqueId |
| `INVALID_FILTER` | `sceneObjects` called without any predicate | use `sceneRoots` for unfiltered top-level walks |
| `INVALID_PARAMS` | bad `limit`, or `sortBy: DISTANCE` without `nearPoint` | follow the message |
| `TIMEOUT` / `NO_PREVIEW` | bridge problem | ensure the preview is open and running, then follow the installed troubleshooting topic (paused preview, missing or duplicate `AgentInspectScript`) |
| `INTERNAL_ERROR` | unexpected Lens-side exception | report; not retryable |

## Capture

`CaptureRuntimeViewTool` renders the runtime scene as an orthographic image. It has two modes selected by whether you pass `uniqueIds`:

| Mode | When | What you control |
|---|---|---|
| **Object mode** | `uniqueIds: ["..."]` is non-empty | Camera auto-frames the combined bounding box. `viewAngle` is *object-relative* for a single uniqueId (so `front` means the front of that object); world-aligned for multi-id framing. `isolate: true` hides every other scene object so nothing occludes the targets. `distance` adds padding around the box. |
| **Scene mode** | `uniqueIds` omitted | Camera looks at `center` (defaults to origin) inside a cube sized by `distance`. `isolate` is ignored — there's no object set to isolate against. `viewAngle` is world-aligned. |

Exact padding, cube size, and image dimensions per `detail` level are lens-side behavior: see the installed **components** topic (wire types).

Common to both modes:
- `viewAngle`: `isometric` (default) | `top` | `front` | `back` | `left` | `right`
- `detail`: `low` (quick checks) | `medium` (default) | `high` (fine details / text)
- `previewName`: which preview — see [Preview routing](#preview-routing)
- `timeoutMs`: bridge timeout, default 5000

### Picking the mode

- **Known specific object(s)** → pass `uniqueIds`. Let the framing do the math. Add `isolate: true` if something is in the way. Use a single-element array for one object; the camera will use that object's rotation so `viewAngle: "front"` is its actual front face.
- **Empty region, arbitrary vantage, or scene-wide overview** → omit `uniqueIds` and pass `center` (or omit it for origin).
- Read an object's `transform { worldPosition }` via `QueryRuntimeSceneTool` if you need a precise `center` for scene mode.
- Prefer `CaptureRuntimeViewTool` over `CapturePanelScreenshotTool` for Lens verification — it renders from any angle and can isolate targets.

## Preview routing

Every preview tool takes an optional `previewName`; its description says what omitting it targets and which names it accepts. Follow the tool descriptions.

- **One preview per check.** Pass the same `previewName` (or omit it everywhere) to every tool in one check, so interaction, queries, captures and logs observe the same preview.
- **Use exact names.** Get them from `PreviewPanelTool` `listPreviews` or `openPreview`. Never invent a label such as `"Player 1"`; if a tool rejects a name, call `listPreviews` again.
- **Separate checks** (multiplayer participants, side-by-side comparisons, parallel agents) each get their own preview. Multiplayer participants must be visible panels; hidden previews don't join a Connected Lens session.
- **Connected Lenses.** Each visible panel is a separate user; read the shared session with `ConnectedLensMonitorTool` — see `ls-clad:specs-sync-kit` §11.
- **UIDs across previews.** Authored objects share UIDs across previews of the same scene; runtime-created objects don't — re-discover in each preview.
- **With the JS debugger (`lsdbg`).** It attaches only to a visible panel, never to a hidden preview, so a check that pairs these tools with `lsdbg` passes the `previewName` that `lsdbg attach` returns to every tool — see `lens-js-debugger` → [Debugging alongside Lens Studio MCP preview tools](../lens-js-debugger/SKILL.md#mcp-preview-tools).
- **Show the user the result.** The user watches their visible Preview panel, not the hidden "Headless Preview" the tools use by default, and a headless `RunAndCollectLogsTool` refresh does not reload the visible panel. Scene edits are applied live to the panel's running Lens without restarting it, so startup code does not re-run against them. When a working milestone lands (the Lens runs cleanly after a build, a verified fix, or just before telling the user to try it), reload the visible panel once with `PreviewPanelTool` `refresh`, `previewName` set to its exact title from `listPreviews` (usually `"Preview 1"`) and `waitForReady: true`. With several visible panels, `refreshPreviews` reloads them together. Do it once per milestone, not after every tool call. It resets the Lens's runtime state in that panel, so skip it while the user is mid-interaction there.

## Rules

1. **Always discover first.** UIDs change across preview resets. Never cache or guess UIDs. Start with `{ sceneRoots { summary descendantsTree(maxDepth: 2) } }` for a shallow view, then drill into subtrees via `sceneObject(uniqueId)` or filter via `sceneObjects(filter: {hasComponents: ["Interactable"]})`.
2. **Use `parentName` to disambiguate.** Multiple objects share the same name in scenes with repeated UI templates — `parentName` tells you which is which. The `summary` projection includes it for free.
3. **Read world position before spatial actions.** `{ sceneObject(uniqueId) { transform { worldPosition } } }` — don't guess coordinates.
4. **Verify visually with `CaptureRuntimeViewTool`** — see Capture above for mode selection and detail levels.
5. **Parallelize independent queries.** Multiple queries with no dependencies can run in parallel. Cross-preview parallelism is safe.
6. **Keep one preview per check** — see [Preview routing](#preview-routing). Mixing previews causes UID lookup failures.

## Common Mistakes

- **Reusing UIDs after preview reset** — see Rules #1 above.
- **Calling `sceneObjects` without a filter** (`INVALID_FILTER`) — use `sceneRoots` for unfiltered walks.
- **Writing `worldPosition { x y z }` or `min { x y z }` etc.** — Vec3 leaves are JSON scalars, no subselection (see Tools above).
- **`property: { componentType: "Button", ... }`** — see Synthetic component types above.
- **Assuming `components { type properties }` returns one entry per type** — see Multi-component reads above.
- **Using `GetRuntimeObjectsByComponent`, `InspectRuntimeObject`, `GetRuntimeSceneOverview`, etc.** Those tools no longer exist. Use `QueryRuntimeSceneTool` for all scene queries.
