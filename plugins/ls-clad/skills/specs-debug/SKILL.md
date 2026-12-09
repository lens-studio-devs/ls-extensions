---
name: specs-debug
description: "Specs layer on `ls-clad:lens-debug`. Load alongside it for Specs-only bugs: IK (InteractionKit), RSG, SyncKit, SnapML, VIO/SLAM tracking, on-device perf tooling, Specs perf rules, world-space UI render order / z-fighting, feature compatibility."
argument-hint: [subsystem and symptom]
user-invocable: false
---
<!--
Copyright 2026 Specs Inc.
SPDX-License-Identifier: Apache-2.0
-->

# Specs Subsystem Debug

Debugging issue: **$ARGUMENTS**

**Layered on top of `ls-clad:lens-debug`** — start there, then read this *in addition* once the symptom is Specs-specific. The orchestrator's rules (Step 0, Pacing, Stop-and-ask, Reading the preview) and its general triage all apply here.

## InteractionKit (IK)

Symptoms: nothing hovers or triggers, a handler never fires, hands never track, the interaction
camera is missing. The package owns the diagnosis: run `/ensure-package-installed InteractionKit`
and follow its **Package documentation handoff**, reading the linked troubleshooting and lifecycle
guidance before adding any workaround. Do not paste probe code from memory; take the member names from the
installed docs.

Durable method (package-independent): log each stage separately — is hand tracking active, is the
interactable registered with a collider on the same object, does the trigger fire, is a camera
found — so the failing stage is evident from one run. If hand tracking never reports, the Lens is
on a device without it (phone preview, or Specs with the provider disabled): guard on that rather
than asserting tracking. A compile-clean Lens can still be inert, so exercise hover, trigger and
release in Preview with the Specs override.

## UI rendering — z-fighting, render order, depth (world-space UIKit)

Symptoms: content bleeds through a panel, panels flicker, or elements paint in the wrong overlap order. Apply the rendering rules in `/specs-build-ui` (detail in the installed UIKit layout topic): a Canvas on every screen root plus one absolute `+Z` (~0.05–0.1 cm) on the node that begins each stacked coplanar layer (never staggered per nesting level), children created with `createChildSceneObjectWithParentLayer` so they inherit the render layer, and a `+Z` float for anything that must overlap other content (popups, dropdown drawers). Depth wins over draw order.

## Remote Service Gateway (Gemini / OpenAI / websocket)

Route to `/specs-ai-remote-service`, which calls `/ensure-package-installed RemoteServiceGateway`
and owns the module, event, and example references of the installed version; read its
troubleshooting topic before adding workarounds.

Durable method: log every connection state transition (open, error, close) and whether audio output
started, so the failing stage is visible. A connection that never opens, a 401/403, or a bare
`Network request failed` all point first at credentials and sign-in: the gateway tokens on the
scene's credentials component and the My Lenses sign-in in Preview (installed RSG troubleshooting
topic), not at your script. Offline Preview cannot prove live service success.

## Sync Kit (multiplayer)

Route to `/specs-sync-kit` (its §10 Preview decoder and recipes) and the installed SyncKit docs
(`/ensure-package-installed SyncKit`: README, then session, storage, lifecycle and troubleshooting
topics). They own the ownership, session-state and remote-change members; do not write probes from
memory.

Durable method: first establish who owns the state and whether the session is ready, then whether
remote-change notifications fire. A property written by a non-owner is discarded silently; a
remote-change subscription that never fires usually means the value is being mutated locally
without going through the synced API. If anchors are unstable but the environment is fine, the
bug is in code (ownership, query timing).

## SnapML

```typescript
// Did inference actually run?
this.mlComponent.runImmediate(false)
const out = this.mlComponent.getOutput('output')
console.log('ML output shape: ' + JSON.stringify(out?.shape))
console.log('ML output length: ' + (out?.data as Float32Array)?.length)
```

If `out` is null, the named output ("output") doesn't exist on this model — re-check the model's output names. If `out.data.length === 0`, the model loaded but inference didn't fire — confirm `runImmediate` or `runScheduled` was called and the input tensor was populated.

## Tracking and environment (VIO / SLAM / Scene Understanding)

If the symptom is "tracking drifts," "anchors slip," "scene mesh wrong," or "depth wrong," the Lens code is usually fine — the environment is the cause.

- **Lighting:** ≥100 LUX measured off walls/floor, not at the light source. Below this, exposure climbs and tracking degrades.
- **Visual features:** every viewpoint needs several distinct corner-rich features. Repetitive patterns (tape lines, checkerboards repeated across a wall) confuse VIO. Add posters, decals, textured props.
- **Static scene:** avoid leafy plants or anything that moves with airflow. Use static props (cactus/succulents, cubes, plinths).
- **Thermal:** hot ambient + high Lens power → throttling / standby. Keep airflow up.
- **Validation:** run the Point Cloud Lens (CV 6DoF Points) on-device — green points = strong features, red = weak. Lots of red → tracking will struggle here.

If the user reports unstable anchors but the environment is fine, the bug *is* in code (Sync Kit ownership, world query timing) — fall through to the subsystem sections above.

## Performance tooling

- **Lens Performance Overlay** (on Specs; all three tools share the same Lens Power scale: 0–100, smooth ≤100, throttling above) — Specs App → Developer Settings → enable overlay. Shows CPU, GPU, FPS, battery, Lens Power live. Consumes some power itself, so its readings are slightly conservative.
- **SPECS Monitor** panel in Lens Studio. Same metrics with more precision; **turn the overlay off** when reading from Monitor to avoid double-counting.
- **Perfetto trace** for CPU hot paths — capture from SPECS Monitor, then analyze with `ls-clad:perfetto-trace-analysis`.

### Specs-specific perf rules (over and above `references/performance.md`)

These contradict or extend general Lens Studio optimization advice — verify after applying:

- Textures ≤ 512×512 unless you actually need more.
- Avoid PBR materials; prefer simpler shading.
- Turn MSAA off unless you've confirmed you need it.
- Use WAV over MP3 for audio; cap simultaneous sounds.
- Disable invisible meshes (they still render) — destroy if unused.
- `UpdateEvent` should do as little as possible; precompute, cache, offload to GPU.

General scripting perf patterns (allocations, handler timing, object pooling) live in `ls-clad:lens-api` → `references/performance.md`; the full script rule set (`PF6` float boxing and other Specs-specific costs included) is `references/js-performance-rules.md`.

## Feature compatibility across Specs models

Some APIs (custom locations, certain camera modes, specific ML capabilities) are gated by Specs model and firmware. If a feature silently no-ops on hardware but works in preview, check the feature's page on <https://docs.lensstudio.com> and its entry in the API reference at <https://docs.lensstudio.com/api> — each lists the platforms it supports — before treating it as a code bug.

## See also

- `ls-clad:lens-api` → `references/performance.md` — general scripting perf patterns
- `ls-clad:lens-api` → `references/js-performance-rules.md` — script perf rules and pre-merge checklist
- `ls-clad:perfetto-trace-analysis` — interpreting CPU traces captured from SPECS Monitor
- `ls-clad:specs-sync-kit` — multiplayer ownership and SyncEntity deep-dives
- `/specs-build-ui` — selects the installed UI package and loads its version-aligned rendering guidance
