---
name: build-mesh
description: >
  Generate a 3D mesh, model, or asset for a Lens (props, characters, scenery). Backends per asset: SPECS text-to-3D (static default), MeshBuilder code (animated, articulated), Blender voxel (blocky, rigged). Returns a GLB with AABB metadata.
---
<!--
Copyright 2026 Specs Inc.
SPDX-License-Identifier: Apache-2.0
-->

# Build a 3D Mesh

`/build-mesh` produces a 3D asset. GLB backends write `Assets/GeneratedMeshes/<Name>.glb` and report AABB metadata; the code-authored backend hands off to the `mesh-builder-scripting` skill and yields a TypeScript artifact instead.

## Backend menu

Three peer backends. Choose **per asset**, by what the asset needs — not by a fixed priority order. **This menu is the single source of backend selection: the build orchestrator and project-init defer here.**

- **SPECS text-to-3D** — static textured props of any style: organic, realistic, stylized, cartoon, low-poly looks alike. Best texture fidelity of any backend; static only; jobs take minutes (async create → poll → download).
- **Code-authored MeshBuilder** — articulated, animated, or parametric content: geometry, materials, animation, and behavior in one TypeScript artifact at zero pipeline latency. Recommended path for anything that must move or articulate (creatures, mechanisms); articulated transform-animation of sub-meshes is where it wins. A static prop being "stylized" does not route here — that is SPECS's domain. Realism ceiling is low: Lens Studio has no canvas textures, only vertex colors / `ProceduralTextureProvider`. **Selected → invoke the `mesh-builder-scripting` skill; it owns execution and the result (a TypeScript artifact, not a GLB).**
- **Blender voxel** — blocky voxel aesthetic, and the ONLY source of rigged GLBs (skinned skeleton in the asset). Needs local Blender (detection: **Post-processing** step 3, item 2). **Selected → read `references/voxel-pipeline.md` first; it owns execution.**

**Default for static assets: SPECS text-to-3D** — it is the quality bar; accept the minutes-long jobs, and use its quality knobs for draft-speed iteration. Record the reason for any non-SPECS choice in the report fragment's `backend_reason` — sub-agent prose is never shown to the user, so a deviation declared only there is a silent swap.

SPECS authenticates through the signed-in Lens Studio session (no API key), so it needs the user signed in. **Signed out** (caller's `is_authorized` is `false` or `unknown`, or a SPECS call returns `NOT_SIGNED_IN` / `NO_API_ACCESS`): drop SPECS, record `backend_reason: signed_out` (or `no_api_access`), and report `status: ok` once the fallback asset exists — the auth statuses are not blockers under this rule. Outside `specs-build-experience`, choose per asset between MeshBuilder and voxel: MeshBuilder runs anywhere and suits simple, stylized, or moving shapes; voxel needs Blender and gives a blocky look or a rigged GLB. Pick whichever keeps the asset recognisable and closest to the theme; without Blender, use MeshBuilder. Inside `specs-build-experience`, the mesh step must leave a GLB at `Assets/GeneratedMeshes/<Name>.glb` and does not own scene or script writes: use voxel when Blender is installed, otherwise keep the proxy GLB as `backend: primitive`. Announce the switch and continue; never stop the build for sign-in. Tool naming, deferred-schema loading, and ask/spawn semantics: see `lens-studio-field-notes` Hard Rule 2 / Cross-runtime orchestration.

**On failure.** A failed generation job must surface and be retried next turn — tool-missing is a retry gate, never a permanent fallback. Retrying on the SAME backend is the preferred recovery; switching backend after repeated failures is a decision to announce AND record (`backend_reason: specs_failure: <error>` or `specs_failure: SPECS_TIMEOUT`), never a silent swap. Auth/access failures (`NOT_SIGNED_IN`, `NO_API_ACCESS`) follow the **Signed out** rule above. Silent degradation to primitives stays banned: deliberate code-authored geometry is first-class only when planned and declared up front, never an unannounced stand-in for a failed generation.

## Per-mesh output contract

Every successful GLB invocation produces:

- `Assets/GeneratedMeshes/<Name>.glb` — non-empty, valid GLB.
- The same two AABB lines on stdout regardless of backend, so the caller's collider math and wrapper-pattern positioning work identically:

```
--- AABB (Lens Studio cm @ 100x import): W x H x D ---
--- AABB center offset (cm): cx, cy, cz ---
```

- A report fragment: `{ name, path, status, backend, backend_reason, aabb_cm, aabb_center_offset_cm, aabb_min_cm, forward_axis, upright, completeness, grounded, animation_available, normalized, size_warning }`
  - `status` — `ok`, or a blocker: `GLB_MISSING`, `NOT_SIGNED_IN`, `NO_API_ACCESS`, `SPECS_TIMEOUT`. `NOT_SIGNED_IN` / `NO_API_ACCESS` are blockers only when the **Signed out** fallback itself could not produce an asset.
  - `backend` — `specs` | `voxel` | `primitive` (signed-out proxy kept, `specs-build-experience` only). (MeshBuilder output follows `mesh-builder-scripting`'s own contract.)
  - `backend_reason` — REQUIRED whenever `backend` ≠ `specs`: what licensed the choice — `specs_failure: <error>` for an announced failure-driven switch, `signed_out` / `no_api_access` for the Signed out rule, the need (`animated/articulated`, `rigged GLB required`) or the user's ask (`blocky aesthetic requested`) for the other backends. Omit when `backend: specs`.
  - `normalized: true` iff `target_size_cm` was passed and the GLB was rewritten by `normalize_glb.js`.
  - `size_warning: true` iff `target_size_cm` was NOT passed and `max(aabb_cm) > 60` (SPECS generates at arbitrary scale).
  - `aabb_min_cm` — the min-corner offset from the origin (cm). Place the mesh at `(x, ground_y - aabb_min_cm.y, z)` for foot-on-floor without re-baking; or pass `ground_contact: yes` and place directly at `ground_y` (then `aabb_min_cm.y == 0`).
  - `forward_axis` — `-Z` | `+Z` | `+X` | `-X` | `unknown` | `n/a`. `upright` — `true` | `unknown`. `completeness` — `verified` | `suspect` | `unverified`. `grounded: true` iff re-seated to min-Y = 0. See the pose contract below.
  - `animation_available` — voxel backend only: `true` when a rigged clip was exported. The caller must not wire `playAnimation` / clip-trigger calls when `false`.
  - `finalization_receipt` — emitted only for `async_stage=finalize_collected`, after this skill has run the post-processing and quality gates. Shape: `{ mesh_name, source: "service_collected", status: "ok" | "refinement_required", path }`. This is the orchestrator's evidence that the collected file went through `/build-mesh`; a service `READY` result or direct calls to the helper scripts are not a substitute.

Verify before reporting success:

```bash
test -s Assets/GeneratedMeshes/<Name>.glb && stat -f%z Assets/GeneratedMeshes/<Name>.glb
```

If missing or 0 bytes, return `status: GLB_MISSING`. Never report a mesh as created without this gate.

## Pose contract (all GLB backends)

- **Upright** — +Y is up; the mesh stands the way the description implies (a robot on its feet, not its back).
- **Forward axis** — Canonical asset front is `-Z`, the direction an identity-rotation camera looks (`vec3.forward` is `+Z`). **Raw GLBs import facing `+Z` (toward the viewer) from every backend**, so `/build-mesh` bakes each mesh to face `-Z` and stamps it canonical — facing is a property of the asset, fixed once, not re-derived at every call site.
- **Ground contact** — a placed mesh should rest on the surface, not intersect it or float above it. When `ground_contact` resolves to yes, the GLB is re-seated (`normalize_glb.js --ground`) so its min-Y is exactly 0. Resolve `auto` as yes for objects that rest on a surface (props, characters, vehicles, platforms); no for things described as floating / flying / hovering / orbiting and for UI.
- **Completeness** — the mesh is the whole subject, not a fragment. `verified` = visually checked or deterministic backend; `suspect` = a shape heuristic tripped; `unverified` = no visual check possible this run (caller confirms post-instantiation).

**Bake facing exactly once.** Never add a second flip downstream — it sends the mesh back to facing the viewer. Voxel output arrives already baked and stamped by its own pipeline (`references/voxel-pipeline.md`). External meshes (user-imported GLB, asset-library pick) go through the same canonicalize loop on ingest: check the stamp with `analyze_glb.js --orient-meta` and treat an unstamped mesh as un-oriented.

## Finalize a collected SPECS GLB

For `async_stage=finalize_collected`, require `backend=specs`, an explicit `mesh_name`, and a non-empty service-collected `Assets/GeneratedMeshes/<Name>.glb`.

Skip remote generation and download, then enter **Post-processing (SPECS output)** with `backend: specs` and run the existing quality gates and output contract unchanged. A successful result MUST include `finalization_receipt: { mesh_name: "<Name>", source: "service_collected", status: "ok", path: "Assets/GeneratedMeshes/<Name>.glb" }`. Where that path would regenerate for a rejected shape or incomplete subject, return `status: REFINEMENT_REQUIRED` plus the same receipt with `status: "refinement_required"`; never create, poll, download, or switch backend in this mode.

## SPECS text-to-3D

Async create → poll → download → analyze through the signed-in Lens Studio session (no API key). Schema and quality tiers: `references/text-to-3d-api.md`.

- **Direct SPECS run** (anything except `async_stage=finalize_collected`): read `references/specs-http-pipeline.md` and run it, then **Post-processing (SPECS output)**.
- **`async_stage=finalize_collected`** (the job service already collected the GLB): skip it; follow **Finalize a collected SPECS GLB** above.
- **Knobs the caller passes** go straight into the create body: `prompt`, `style`, `negative_prompt`, `seed`, and the quality knobs. Omit the quality knobs to let the server default to `balanced`; `output_quality` accepts `compact` / `balanced` / `standard`, `preview_quality` and `reconstruction_quality` accept `fast` / `balanced` / `high`. Shape the prompt per **Flat / low-relief assets** before the create call.

## Flat / low-relief assets

How an asset sits in the world is the **plan's** decision, carried on each mesh's `rest` field (`upright` | `flat_on_surface` | `wall_mounted` | `held`) — do not reverse-engineer it from dimensions. Read `rest` and shape the prompt to it. Shape it into the positive prompt before the create call.

- `rest: upright` / `held` (the default) → describe the freestanding form and append `, single freestanding 3D asset, complete from every angle` so the model imagines back/side silhouettes.
- `rest: wall_mounted` → describe a flat front face meant to be seen head-on.
- `rest: flat_on_surface` → the flat / low-relief rules below apply.

**Fallback when `rest` is absent** (legacy plan): infer `flat_on_surface` only when the plan's `target_size_cm` has one axis much thinner than the other two (a flat slab — e.g. 8×1.7×7.6) or the description names a *mark / tile / inlay / decal / symbol / glyph / plaque / rune / board face*; otherwise treat as `upright`. An explicit `rest` from the plan always wins over this guess.

**When `rest: flat_on_surface`:**
- **Describe flatness positively, and name the silhouette:** `a single flat <shape>, thin low-relief tile lying flat face-up` — e.g. `a single flat X-shaped tile, thin low-relief, lying flat face-up`; for a ring, `a single flat donut/ring tile with a clear open hole through the centre, thin low-relief, lying flat face-up`. Naming the outline (an X, a ring with a hole, a letter) makes the model render the silhouette rather than a chunky solid.
- **Do NOT append the freestanding isolation** (`single freestanding 3D asset, complete from every angle`). For a flat mark that phrasing is actively harmful: it tells the model to make a stand-alone all-angle object, which it satisfies by **standing the mark upright on a base plate / pedestal** — measured directly (both tic-tac-toe marks generated as vertical shapes on unwanted base plates and had to be re-rolled). Use `single flat asset lying flat` framing instead. Never negate `base` / `pedestal` / `stand` in `negative_prompt` — the noun leaks into positive conditioning; rely on the positive `flat / thin / low-relief / lying flat` language, which leaves no room for a pedestal.
- **Orientation is a rotate, not a re-roll.** The thin axis is "up"; the mark lies in the ground plane. If a flat mark still generates standing on edge, that is a **deterministic post-gen fix** (`normalize_glb --rotate … --ground --mark-canonical`), not a regeneration. Regenerate (per **Analyze** in `references/specs-http-pipeline.md`) **only** for structural defects a transform can't fix — an added base plate, a solid where a hole belongs, a chunky sculpture instead of a flat tile.

## Post-processing (SPECS output)

**1 — AABB.** Extract from the freshly written GLB:

```bash
node <skill-tools-dir>/analyze_glb.js Assets/GeneratedMeshes/<Name>.glb --aabb
```

This emits the two unified AABB lines, calculated from the GLB's accessor min/max walked through the scene-graph transforms.

**2 — Normalize size at the asset boundary (CRITICAL).** SPECS output is often human-scale (~100 cm) — usually too big for the Specs 53×77 cm viewport. **Do not let the caller fix this with `setLocalScale`.** Scale on a SceneObject leaks into every component on the node: `ColliderComponent.shape.size` is read in local units, so a 12 cm collider on a node scaled 1/12 becomes 144 cm in world space (Hard Rule 6.2 in specs-experience-builder). The wrapper pattern is one mitigation, but the root cause is using node scale as units conversion — fix it here, at import.

- If `target_size_cm` was passed → ALWAYS normalize, regardless of current size:
  ```bash
  node <skill-tools-dir>/normalize_glb.js \
      Assets/GeneratedMeshes/<Name>.glb Assets/GeneratedMeshes/<Name>.glb \
      --max-dim=<N>            # for single-number target_size_cm
      # OR
      --target=<W>,<H>,<D>     # for "W,H,D" target_size_cm
      # AND, when ground_contact resolves to yes:
      --ground                 # re-seat min-Y → 0 (foot-on-floor)
  ```
  `normalize_glb.js` rewrites POSITION accessor data (and translation components of node transforms) so the resulting AABB matches the target. Rotations are preserved. The output overwrites the input — same path, normalized. After normalization, re-parse the new AABB via `analyze_glb.js --aabb`.

  **When a mesh needs BOTH a rotation and target sizing, do it in ONE invocation** — pass `--rotate`/`--yaw` and `--target`/`--max-dim` together (the tool scales in the authored, pre-rotation frame first, then bakes the rotation, so give `--target` dimensions in the **pre-rotation** frame). Do **not** run two passes ("rotate, then re-normalize to target"): a per-axis `--target` in the second pass scales the basis columns of the matrix the first pass rotated, which **shears** the geometry (a mark that comes back standing upright and is fixed this way arrives corrupted, forcing a full regeneration). The tool now refuses this — a per-axis `--target` on an already-rotated mesh exits with an error pointing back to the single-pass call — so if you hit it, re-run the rotation and target as one invocation on the original, un-rotated GLB rather than re-normalizing the rotated output.
- If `target_size_cm` was NOT passed AND `max(aabb_cm) > 60` → set `size_warning: true` and WARN: the caller should pass `target_size_cm` so the GLB is normalized at the asset boundary, or accept the size and use the wrapper pattern (scaled visual child, unit-scale collider parent) — downstream `setLocalScale` is NOT a fix.
- Otherwise → no normalization, no warning.

If `target_size_cm` was omitted but `ground_contact` resolves to yes, run `normalize_glb.js <in> <out> --ground` on its own. (`--max-dim`/`--target`, `--ground`, `--yaw`/`--rotate`, and `--mark-canonical` all live in `normalize_glb.js`, so size, foot-on-floor, and facing are one code path for every backend — baked into the asset and stamped once, then trusted downstream.)

**3 — Completeness & orientation: detect → bake → verify → stamp.** Generative output can return wrong proportions (a sphere as a flat disc), an arbitrary facing, or a *fragment* of the subject (asked for a spaceship, got only a cockpit). The AABB is blind to all three.

1. **Shape heuristic (always, no dependencies).** `node <skill-tools-dir>/analyze_glb.js <glb> --shape`. If it reports `flat=true` or `sliver=true` and the subject is NOT meant to be flat/thin (a coin, plate, blade, platform legitimately are), set `completeness: suspect` and regenerate once with a refined prompt.
2. **Render + look (when Blender is reachable).** Geometry alone doesn't reveal which way a mesh faces, and heuristics ("longest ground axis is forward") misfire across object types — a car is longest front-to-back, a sofa side-to-side:
   ```bash
   # Blender detection (owner for every backend): an empty BLENDER means Blender is unavailable.
   BLENDER="$(command -v blender || (test -x /Applications/Blender.app/Contents/MacOS/Blender && echo /Applications/Blender.app/Contents/MacOS/Blender) || (test -x /usr/bin/blender && echo /usr/bin/blender))"
   [ -n "$BLENDER" ] && "$BLENDER" --background --python <skill-tools-dir>/preview_glb.py -- Assets/GeneratedMeshes/<Name>.glb
   ```
   `Read` the front/side/¾ PNGs in `Assets/GeneratedMeshes/preview/` and confirm: (a) the **whole** subject is present — if a "spaceship" is just a cockpit, regenerate with explicit whole-object language (`"complete spaceship with fuselage, wings, and engines, full body"`); (b) which view is the **front**; (c) proportions match the description. Max 2 regen retries.
3. **Bake + stamp.** Compute the yaw (or a full `--rotate=<rx,ry,rz>` if it imported on its side) that turns the front to `-Z`, then:
   ```bash
   node <skill-tools-dir>/normalize_glb.js Assets/GeneratedMeshes/<Name>.glb Assets/GeneratedMeshes/<Name>.glb --yaw=<deg> --mark-canonical
   ```
   `--mark-canonical` writes `asset.extras.lsCanonical = { forward_axis: "-Z", upright, grounded, version }`; downstream reads it via `analyze_glb.js --orient-meta` and trusts an oriented mesh instead of re-detecting. Re-render and confirm the front **actually** faces `-Z`; set `forward_axis: -Z` only if the re-render clearly shows it.
4. **Uncertainty stamps `unknown`, never a hopeful `-Z` — and movers are not exempt.** "It rotates at runtime via `faceDirection`, so static facing matters less" is *false*: runtime yaw composes with the baked baseline, so an unverified baseline makes the mover face wrong every frame — the tail-first-helicopter failure. When Blender is NOT reachable, skip the bake: set `completeness: unverified`, `forward_axis: unknown`, leave the mesh unstamped — the consumer falls back to a post-instantiation `CaptureRuntimeViewTool` check. Never bake a blind guess: an unstamped mesh is honest, a wrongly-baked one is a silent defect.

## Scale and instantiated prefabs (the 100× trap)

Lens Studio imports every GLB at 100× (glTF meters become cm), so the `AABB (Lens Studio cm @ 100x import)` line IS the final displayed size — the caller does NOT call `setLocalScale` for default sizing, and `aabb_center_offset_cm` tells the wrapper-pattern collider where the visual centroid sits relative to the origin. Size is fixed at the asset boundary with `target_size_cm` (post-processing step 2).

Prefabs instantiated from any `/build-mesh` GLB carry `localScale = vec3(100, 100, 100)`. Wrap the prefab and tween the wrapper's scale 0..1; never tween the prefab transform directly (a naive `0.2` reads as 0.2 cm of authored scale → a sub-millimeter speck). See `references/prefab-scale-trap.md` for the wrapper pattern, the inline `× 100` fallback, and the FarmGame.ts bug post-mortem.

## Concurrency (caller responsibility)

SPECS has a server-side concurrency cap: run at most **4 simultaneous jobs** per turn (fan out the creates, then poll and download together), then wait for all GLBs before starting more — exceeding the cap risks timeouts/5xx. `/build-mesh` is single-mesh — the caller batches; the local backends have no server-side cap.

## Request

$ARGUMENTS

Resolve `mesh_name` if not provided — PascalCase from the description. Parse the flags after `|`: `backend=` (`specs` | `meshbuilder` | `voxel` — a direct per-asset choice; omit to choose from the menu yourself), `async_stage=` (only `finalize_collected`), `target_size_cm=` (single number = uniform max-dimension cap, preserves proportions; `W,H,D` = per-axis — you almost always want to pass the caller's size estimate), `ground_contact=` (`yes` | `no` | `auto`), and the SPECS knobs (`output_quality`, `preview_quality`, `reconstruction_quality`, `seed`, `style`, `negative_prompt`). Dispatch `finalize_collected` directly to its section above. Otherwise follow the selected backend's routing in the **Backend menu**: `specs` runs the pipeline below, `voxel` and `meshbuilder` hand off as stated there. Return the per-mesh output contract (MeshBuilder returns `mesh-builder-scripting`'s result instead of a GLB).
