---
name: lens-studio-field-notes
description: Plugin-specific field notes for Lens Studio work — scene/asset tool selection (VirtualScene-first), the domain-skill index, Editor API delegation specifics, and scene-prep slash commands. Loaded by /lens-studio-router.
user-invocable: true
---
<!--
Copyright 2026 Specs Inc.
SPDX-License-Identifier: Apache-2.0
-->

# Lens Studio Field Notes

## Hard Rules

The canonical copies of the cross-cutting rules other ls-clad skills and agents reference.

1. **No raw HTTP, no Bash workarounds for MCP.** Never use `curl`, `fetch`, `wget`, or any raw HTTP/REST call to reach the Lens Studio MCP server — or to fetch an asset a Lens Studio MCP tool already provides — and never shell out to `tsc`/Node via `Bash` to compile or "fix" what an MCP tool owns (use the `RecompileTypeScriptTool` MCP tool). Always use the Lens Studio MCP tools in your tool list. If an MCP tool fails or seems absent, treat it as the naming/schema/retry issue in rule 2 — never as license to work around it. A hand-downloaded or hand-placed asset file is invisible to Lens Studio until imported through the proper tool.

2. **Naming MCP tools across runtimes — name by bare tool name; resolve the prefix per runtime.** In skill/agent prose, refer to a Lens Studio MCP tool by its **bare CamelCase name** (`ExecuteEditorCode`, `VirtualScene`, `scene-graphql`) — **never** the fully-qualified `mcp__<server>__<Tool>` literal. Only the server prefix + separator vary by runtime; the tool name itself is invariant:
   - **Claude Code:** `mcp__lens-studio__<Tool>` (hyphen server, `__` separator). These tools are **deferred** — a tool "not in your list" or an `InputValidationError` means the schema is NOT LOADED YET (it does **not** mean the tool is missing): run `ToolSearch({query: "select:mcp__lens-studio__<Tool>"})` once to load it, then call the tool. First-turn retry gate, never a permanent fallback.
   - **Codex:** `mcp__lens_studio.<Tool>` (underscore server, `.` separator), surfaced directly — **no `ToolSearch` step**.
   - **Cursor:** its own MCP namespace, surfaced directly — **no `ToolSearch` step**.

   The fully-qualified literal is correct in exactly two places: the `query` argument of a Claude-only `ToolSearch({query: "select:…"})` call (gate such lines with "On Claude Code, …" so other runtimes skip them), and Claude-only manifests (`.claude-plugin/settings.json`, agent `tools:` frontmatter) — leave those literal. Everywhere else, use the bare name and resolve the prefix to your runtime's form. Never fall back to `curl`/HTTP or silently degrade because a tool "isn't in your list."

3. **Units & coordinates (runtime).** Lens Studio uses a right-handed coordinate system: +X cross +Y gives +Z. The vec3 constant `forward` is defined as `(0, 0, 1)` (+Z). A camera with identity rotation faces towards world −Z. World units are **centimeters (cm)**. Rotations are **degrees in the Editor API** but **radians at runtime** — convert at the boundary.

4. **One writer surface — no mixed-surface patching.** Build/repair the scene through a single surface (VirtualScene is the default; see `ls-clad:scene-construction`). Do NOT reach for `scene-graphql setProperty`/`addComponent` or `ExecuteEditorCode` to "patch around" a malformed VirtualScene apply — that mixed-surface path leaves orphaned partial state in the user's project. The recovery path for a bad apply is re-issuing a corrected VirtualScene apply, not patching it on another surface.

5. **Bounded tool-failure fallback — degrade in-surface, don't loop.** When a Lens Studio tool is correctly invoked (schema loaded per rule 2) and still fails or reports unavailable/unusable, do not re-issue the same call in a loop and do not switch to a raw-HTTP/`Bash` workaround (rule 1). After at most one retry, fall back to the documented alternative — or to the underlying signal the tool would have produced — continue the build, and note the degraded step in your report. Decide this from the tool's own result only; never branch on an assumption about the runtime or environment (e.g. "this is CI"). Each tool's owner states its specific fallback (for example `IconSelector` → a text/emoji glyph or omitted icon). Note one non-fallback: a failed/absent `RecompileTypeScriptTool` has **no** substitute that proves type validity — a types-stripped transpile is not a type-check — so report the build type-unverified rather than accepting the transpile as a pass.

6. **MCP liveness probe.** Outside the router (its Gate uses `gate-diagnose.ts`), check that the Lens Studio MCP server is up with this probe; it works on Lens Studio builds without a GUI. On Claude Code, preload the schema first: `ToolSearch({ query: "select:mcp__lens-studio__ExecuteEditorCode", max_results: 1 })`. Then call `ExecuteEditorCode` once with inline code `return "ok";`. `"ok"` → reachable. `InputValidationError` → the schema is not loaded (rule 2), not unreachable: run the preload and probe again. Any other error → unreachable. The probe does not check that a project is loaded — the platform init skill (`specs-project-init` / `snapchat-project-init`) does.

7. **Specs packages were renamed in Lens Studio 5.25, and every Specs package restarts at version 4.0.0.** `SpectaclesInteractionKit` is now `InteractionKit`, `SpectaclesUIKit` is `UIKit`, `SpectaclesSyncKit` is `SyncKit`, and several other packages lost their prefix. Before you install, import, detect or update any Specs package, read `/specs-package-renames`: an installed package under either name counts as installed, never install a second copy beside the legacy one, and imports, prefab names and scene-object names follow the installed packages (4.0: `IK` from the `IK.ts` entry, prefab/scene object `InteractionKit`, `SyncKit`; legacy: `SIK`, `SpectaclesInteractionKit`, `SpectaclesSyncKit`). Other skills may still use a legacy name; read them through that table.

## Cross-runtime orchestration

This plugin ships to Claude Code, Cursor, and Codex from one source. The orchestration primitives below differ per runtime — apply them by **intent**, not by the literal Claude tool name. (MCP tool naming is Hard Rule 2.) This is the canonical home; other skills/agents point here.

- **Spawn a subagent.** If your runtime can spawn one, do so — Claude Code: `Agent({ subagent_type: "ls-clad:<name>" })` (plugin-qualified; the bare name fails to resolve); Cursor: its subagent facility; Codex: a generic spawn (e.g. `multi_agent_v1.spawn_agent`) given the agent's instructions — there is no typed `ls-clad:` interface there. **If named Markdown agents are unsupported**, read `../../agents/<name>.md` and pass its instructions to a general-purpose subagent. Run inline only when no supported subagent mechanism exists; this is not a missing install. Only treat a spawn failure as a bad install when the agent's source file is genuinely absent.
- **Spawn several subagents at once.** Independent work must be dispatched as multiple spawn calls **in one assistant message** — that co-location is what makes them run concurrently; one spawn per message is serial. Claude Code permits nested spawns (three subagent layers below the main conversation by default), so being a subagent is not a reason to serialize; a subagent that must not delegate has `Agent` withheld from its `tools` list instead.
- **Continue a long-running subagent.** Claude Code: `SendMessage({ to: <agentId> })` to reuse a spawned verifier/worker across turns (on failure, spawn fresh). Runtimes without a persistent-subagent-session facility: spawn fresh each time, or run the agent's procedure inline.
- **Invoke a skill.** Claude Code: the `Skill` tool / `/<skill-name>` (plugin-qualified `ls-clad:<skill>`); otherwise read `../<skill>/SKILL.md` and follow it inline.
- **Resolve a plugin file path.** A relative path in a skill file (`references/x.md`, `../lens-api/references/conventions.md`) starts from the folder of the file that cites it. Resolve it against that folder and pass the absolute path to a tool that needs one (`ExecuteEditorCode` `path`, a shell command). `<skill-dir>` is the citing skill's directory (the folder that holds its `SKILL.md`). `<ls-clad>` is the plugin root: two levels above the directory of any ls-clad skill you have loaded. Read a cited file at its resolved path before searching for it.
- **Ask the user.** Present a *blocking* choice with your runtime's ask facility and wait — Claude Code: `AskUserQuestion` (blocking); Cursor: its ask tool (non-blocking — end your turn and wait yourself; it does not recognize the literal `AskUserQuestion`); Codex: an ask tool in Plan mode only (`codex exec` is non-interactive). Block **only when no human can answer in this run at all** — never merely because the literal symbol is absent.
- **Show progress.** Claude Code: `TaskCreate`/`TaskUpdate`; runtimes without a task facility: terse inline per-phase status lines. The requirement is *visible progress*, not the specific tool.

## See-and-fix loop

The canonical verification recipe — other skills point here. Run it after each meaningful change:

1. **`RecompileTypeScriptTool` is the type-check of record** — read the errors, not just the exit status. A LensifyTS / `tsc-only` transpile (or a "not configured" result) does **not** establish type validity: it strips types without checking them, so enum-vs-string, wrong imports, and non-existent members pass silently. If `RecompileTypeScriptTool` did not run a real type-check, treat the build as **type-unverified** — say so in your report; do not claim it compiles, and do not accept a transpile as a pass (Hard Rule 5). Strict enforcement is the harness's job (a `tsc --noEmit` gate against the installed package declarations), not a `Bash` workaround here (Rule 1).
2. **`RunAndCollectLogsTool`** — capture an error baseline *before* the change, diff after. New errors are yours.
3. **`CaptureRuntimeViewTool`** — capture the running preview. **For text, cross-check:** it can drop Text components when several labels are in frame, so judge text rendering from `CapturePanelScreenshotTool` instead.
4. **Read the captured image** and actually judge the pixels with full code context — does it look like what the code claims to build? If the image contradicts what `QueryRuntimeSceneTool` scene data says, suspect the instrument before the scene: cross-check with the other capture tool (~5s) before acting on the discrepancy.
5. Fix, re-capture. Repeat until the capture matches intent.

Verification runs **inline in the main agent** — the point is multimodal judgment on your own output. Under context pressure, delegate a *batch* of captures to a generic ad-hoc subagent and have it report back; never maintain a standing verifier.

**Temporary instrumentation.** When a capture looks wrong and the cause isn't obvious: inject a temporary log probe (a script edit or an `ExecuteEditorCode` print), run, observe the logs, read the source, fix the *cause* — then REMOVE the probe and grep to confirm no leftovers.

**Blind-spot checklist** — what a single screenshot cannot show:

1. **Anything animated** — capture at 2+ timestamps, never one frame.
2. **Heavy scenes** — one perf sanity probe: texture sizes, material/mesh counts via `asset-graphql` queries.
3. **Movement/flight paths** — sanity-check against scene bounds with `GetBoundingBox`, not just the visible frame.
4. **Silent-failure classes no screenshot reveals** — property writes in `onAwake`, hand-written `.mat` YAML, CW winding. Search the project for these.

**Capture hygiene.** Frame the object under test. Never re-read a stale capture after the scene has changed — capture again.

### Protect a build that already passes

Once every requested feature is written and the type-check (step 1 of the loop above) is clean, apply these rules to each later edit until the build is delivered. Before that point, fix errors forward.

- **Snapshot:** copy the scripts to a temporary directory outside the project at that point, and again each time another check turns green.
- **Re-run and restore:** after each edit, re-run every check the task provides, including any render or lint command from the task or harness. Judge a runtime error by a fresh `RunAndCollectLogsTool` call, not by its timestamp (see [`lens-log-analysis`](../lens-log-analysis/SKILL.md)). When a check turns red, copy the saved scripts back and recompile before debugging forward.
- **Lint WARNs:** do not restructure working code to clear a WARN. Clear it only with a small edit that keeps the behavior the same, or list it in the report. For code that already passes, this overrides the module-scope `requireAsset` rule in [`lens-api`](../lens-api/SKILL.md) "Common Gotchas"; follow that rule when writing new code.
- **Stop:** after the limit the task sets (about three cycles on one error when it sets none), restore the saved scripts and report the error.
- **Cache:** never delete `Cache/TypeScript/`. Retry the recompile once, then report the error.

## Definition of done (Specs builds)

Outcome checks, not steps — verify these before declaring a build done; how and in what order is your call:

- **Every asset imported through a Lens Studio tool** — its `.meta` exists. Hand-placed files are invisible to the project.
- **Plan ↔ disk ↔ scripts agree** — every planned asset is on disk AND referenced by a script; an asset generated but never wired (or promised but missing) is a gap to fix before sign-off.
- **UI built from UIKit primitives** (Frame for the panel, RoundedRectangle for an inner card, FlexLayout / GridLayout, ElementContent, Button) inside a `<Name>UI.ts` module, wired via `@input` typed as the UI class (never `ScriptComponent` + `getScript` casts). No hand-rolled BackPlate (RenderMeshVisual + SimplePBR), hand-rolled Button (collider + Interactable + Text), hand-made panel close button, or hand-positioned label stacks — these compile clean and render, which is exactly why they need a deliberate check. Dismissal is the Frame's built-in close button.
- **Every declared `@input` is actually connected — no unwired required inputs.** A required `@input` left unset throws `Input <name> was not provided for the object <X>` on the **first frame**, before your own null-guards run, and it only shows at runtime. For a reference you create during the build, wire it into the component's input through `VirtualScene` (the same write that creates the objects), or hold the reference you already have in code — never declare a required `@input` and rely on Inspector wiring the code-first build never performs. Verify: the first seconds of playback contain no `was not provided` error.
- **Scene graph written through `VirtualScene`** and saved.
- **`RecompileTypeScriptTool` clean** — a real type-check against the installed package declarations, not a types-stripped transpile; if it could not run, the build is type-unverified, not clean. **`RunAndCollectLogsTool` clean** at runtime.
- **A capture reviewed** per the See-and-fix loop (2+ timestamps for anything animated).
- **Icons preferred for UI elements** — pass only `name` to `IconSelector`.
- **Background music** — announced default for game-like/ambient experiences (state it in the plan so the user can strike it); omit for utility/tool UIs or on opt-out.

**Escalation rule:** if one specific item regresses repeatedly, promote that ONE item to a hard rule — do not rebuild enforcement machinery around the whole list.

## Verify the API surface before writing

Before writing against any unfamiliar Lens Studio API, grep `Support/StudioLib.d.ts` (or the project's bundled `.d.ts`) for the class/enum/method signature — the d.ts always wins over any cheatsheet. For conceptual/behavioral questions, query the `QueryLensStudioKnowledgeBase` MCP tool.

For a separately versioned package, use the skill that owns it (for example UIKit:
`/specs-build-ui`, Sync Kit: `/specs-sync-kit`, renamed 4.0 packages:
`/specs-package-renames`); its installed docs come through
`ensure-package-installed`'s **Package documentation handoff**. Never substitute
behavior remembered from another package revision.

## Where docs, samples and packages live

- **Docs:** <https://docs.lensstudio.com> for guides, <https://docs.lensstudio.com/api> for the API reference.
- **SPECS samples:** <https://github.com/specs-devs/samples>.
- **SPECS packages:** the package catalog (`ls-clad:specs-package-catalog`); their public source is <https://github.com/specs-devs/packages>.

Take every docs or repository URL from this list, from a skill, or from an installed package's docs — never type one from memory. When a docs snippet names a sample without linking it, look for it in `specs-devs/samples`. If it is not there, no such sample exists: say so and build from the docs.

**SnapML on SPECS:** there is no SnapML sample or package. The docs at <https://docs.lensstudio.com/develop/capabilities/snapml/ml-overview> and the `MLComponent` types in the project's `.d.ts` are the only references.

## Scene & Asset Tools

Tool surfaces for building scenes, in order of preference:

1. **VirtualScene** — Batch declarative scene + asset manipulation in one `apply` call (creates, modifies, deletes; mixed scene objects and assets). Use `read` to introspect (serializes the scene to `.virtual-scene.json` for grep/file-tool inspection at zero MCP cost). **This is the default surface for any scene write.** A single `apply` replaces 50+ scene-graphql/asset-graphql mutations.
2. **scene-graphql / asset-graphql** — **Discovery and introspection only.** Use for `presets { ... }`, `__type` / `__schema`, `allAssets(nameContains: ..., typeFilter: ...)` / `assetsByName(name: ..., typeFilter: ...)` to search the broader asset library (including package-imported assets like IK prefabs that VirtualScene `read` doesn't index well), and `createSceneObjectFromPreset` for the few SceneObject presets VirtualScene doesn't cover (Camera Object, Image Object, Text Object). Do NOT use `setProperty` / `createSceneObject` / `addComponent` / `createAssetFromPreset` — those go through VirtualScene.
3. **editor-api (skill) / editor-api-specialist (subagent)** — For `ExecuteEditorCode` (LensStudio:* modules, complex traversals, bulk mutations sharing execution context). **Before any `ExecuteEditorCode` call, load the `ls-clad:editor-api` skill** — it carries the `findInterface` namespace / `I`-prefix rules and the `editor.d.ts` lookup workflow that prevent the most common Editor API failures (guessed `Editor.*` symbols that don't exist). For heavy work (2+ EEC calls or several `editor.d.ts` lookups), delegate to the `editor-api-specialist` subagent instead — it auto-loads `editor-api` and keeps the noise out of your context. Never hand-roll Editor API code from memory.

For VirtualScene `apply` syntax and instruction details, read `ls-clad:scene-construction` → `references/virtual-scene.md`. For GraphQL syntax (when discovery/introspection genuinely requires it), read `ls-clad:scene-construction` → `references/scene-graphql.md` or `references/asset-graphql.md` before writing queries — wrong syntax causes silent failures. The `ls-clad:scene-construction` skill covers cross-tool selection.

### Reading scene state between VirtualScene applies

`VirtualScene { command: "read" }` (callable any time — before or between `apply`s) serializes the scene to `.virtual-scene.json` at the project root. For inspection-only reads (filtering one object, checking a property, extracting an ID), use `jq` against that file directly — it's zero-cost and zero-MCP. Don't reach for `python3 -c "import json..."` heredocs.

```bash
# Find SocialFeed object's components
jq '.sceneObjects[] | select(.name=="SocialFeed") | {id, comps: [.components[].type]}' .virtual-scene.json
```

**Safety**: this file is VirtualScene's view of state. Trust it between consecutive VirtualScene applies in a single-writer session. Do NOT trust it after `ExecuteEditorCode` mutations, scene-graphql mutations, UI interactions, or runtime changes — re-run `VirtualScene cmd=read` instead.

## Canonical Call Recipes

For exact GraphQL discovery syntax, do NOT invent argument names — load the authoritative references instead:

- **scene-graphql / asset-graphql syntax** → load `ls-clad:scene-construction` and read `references/scene-graphql.md` or `references/asset-graphql.md`.
- **Runtime/preview state** (live scene at render time, rendered pixels, hand-interactor input, runtime logs) → that's a different surface. Use the `preview-inspection` skill, or run the See-and-fix loop (above) for multi-step verification.

### Author time vs runtime — two surfaces for the same data

Lens Studio has two phases, and most scene data (bounds, transforms, materials, component values) is readable/writable from a *different* surface in each. Reach for the wrong-phase surface and you get a silent no-op or a "method doesn't exist" error, not a helpful one. Match the surface to the phase:

| | **Author / editor time** (building the scene, not running) | **Runtime** (preview running) |
|---|---|---|
| Surface | MCP tools (VirtualScene, `GetBoundingBox`, …), scene/asset-graphql, `ExecuteEditorCode` | runtime Lens API in `.ts` scripts, `QueryRuntimeSceneTool` (`preview-inspection`) |
| Bounds / AABB | `GetBoundingBox` MCP tool | `rmv.worldAabbMin()/worldAabbMax()` in script, or `QueryRuntimeSceneTool { … bounds }` |
| Material color | `setProperty(propertyPath: "passInfos.0.baseColor")` | `mat.mainPass.baseColor = …` |

The same author-vs-runtime split is documented per-property in `materials` § Editor/GraphQL vs Runtime API and `lens-debug` § Layout wrong at runtime (the AABB card). When in doubt about which phase you're in: if a preview is *running* and you want what's actually on screen, that's runtime; everything else is author time.

### scene-graphql discovery
- `{ allSceneObjects(nameContains: "X") { id name } }`
- `{ allSceneObjects(hasComponent: "Camera") { id name } }`
- `{ sceneObject(id: "uuid") { id name components { type } } }`
- `{ rootSceneObjects { id name } }`
- Filter args (only these): `nameContains`, `hasComponent`, `hasProperty`, `limit`, `offset`. There is no `filter:` and no `scene` root field.

## Editor API Delegation

The rule for **all** Editor API work: **load the `ls-clad:editor-api` skill before writing any `ExecuteEditorCode` code.** Never hand-roll Editor API code from memory. The skill carries the `findInterface` namespace / `I`-prefix rules and the `editor.d.ts` lookup workflow.

**Load inline vs. delegate — the skill is loaded either way:**

- **Single call, no type hunt** → load `ls-clad:editor-api` and call `ExecuteEditorCode` yourself.
- **Heavy work** → delegate to the `editor-api-specialist` subagent (it auto-loads `editor-api`), so the intermediate noise stays out of your context.

When in doubt between the two, delegate: an unnecessary subagent call is one round-trip; hand-rolled Editor API code is a debug spiral.

Delegate (rather than load inline) whenever you need to:

- **Access `LensStudio:*` modules** — FileSystem, Shell, Network, Preview, App; hidden/internal modules such as Engine only after checking public declarations or using a guarded workflow-specific import
- **Make 2+ `ExecuteEditorCode` calls or several `editor.d.ts` lookups** for one task
- **Perform complex scene traversals** — recursive walks, filtering, bulk queries
- **Do bulk mutations** — operations that must share execution context

The subagent starts fresh with no context about your scene. Give it specific, actionable instructions — not high-level goals:

- **BAD:** "Set up the scene for a face filter"
- **GOOD:** "Create a SceneObject named 'Face Mask' as child of the Face Tracking object (ID: abc-123). Add a RenderMeshVisual component. Set its material to the FaceMaskMaterial asset (ID: def-456)."

Include: target object names and IDs, exact property values, parent-child relationships, and order of operations. The more specific your delegation, the fewer round-trips needed.

### Domain Skills

Invoke these skills **during planning, not just execution** — they document requirements that cause hours of debugging when missed. For the full domain-skill table (camera-and-rendering, materials, shader-graph, vfx-graph, physics, lens-api, lens-debug) and when to invoke each, see `ls-clad:scene-construction`. The three scene-construction reference files are:

| Reference | When to read |
|---|---|
| **`ls-clad:scene-construction` → `references/virtual-scene.md`** | Batch scene + asset manipulation via the VirtualScene MCP tool — `read`/`apply`, instruction format, reference syntax (`@id:`, aliases), phase ordering. Read before any scene-write work; this is the default scene/asset surface. |
| **`ls-clad:scene-construction` → `references/scene-graphql.md`** | Exact GraphQL syntax for scene-graphql discovery operations — `presets`, `__type`/`__schema`, the few preset creates VirtualScene doesn't cover. Read when introspection actually requires GraphQL. |
| **`ls-clad:scene-construction` → `references/asset-graphql.md`** | Exact GraphQL syntax for asset-graphql discovery — `allAssets`, `assetsByName`, asset library search including package-imported assets. Read when searching the broader asset library. |

## Platform setup before testing

Project target, camera tracking mode, and preview simulation input are platform-dependent and must match the Lens's intent **before** you preview — defaults are frequently wrong, and a wrong default yields a build that looks fine in the editor but does nothing in preview. Don't hand-roll these; run the platform init skill:

- **Specs** → `specs-project-init` (auto-fixes Specs target, Perspective + `DeviceTracking` World, Specs preview device).
- **Snapchat** → `snapchat-project-init` (inline checklist: tracking mode, preview input, target — each inferred from what the Lens does).

For a full guided build (not just setup), `lens-studio-router` hands off to the platform's builder — Specs invokes the `specs-build-experience` skill (a step-decomposed orchestrator that spawns fresh `ls-clad:step-*` agents per pipeline step; the single-agent `specs-experience-builder` is retained only as an opt-in whole-build fallback), Snapchat spawns the `snapchat-experience-builder` agent — each running the matching init skill above as part of its pipeline.

## Scene Preparation

Before any scene generation task or when starting fresh:
1. **Reset the preview** — use `/reset-preview-environment` to clear existing objects, reset the camera, and establish a log baseline
2. **Ensure dependencies** — use `/ensure-package-installed` to verify required packages are present before building

## Best Practices

- When a rendering issue persists, check the full pipeline: camera type → render layer → Canvas component → material blend mode — not just the object itself
