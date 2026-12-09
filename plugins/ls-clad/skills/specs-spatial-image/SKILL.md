---
name: specs-spatial-image
description: Turn 2D photos into 3D spatial images on Specs with the SpatialImage package (depth mesh, flat placeholder, angle-aware depth, gallery). Load when implementing spatial photo viewing, 3D image galleries, or depth-based image display.
user-invocable: false
---
<!--
Copyright 2026 Specs Inc.
SPDX-License-Identifier: Apache-2.0
-->

# Spatial Image — 2D to 3D Spatialization

Use this skill to decide whether SpatialImage fits and to apply the
version-independent footguns. Do not use it as an API reference: components,
members, prefab wiring, credentials setup, and examples live in the installed
SpatialImage package docs.

Load `/lens-api` for generic Lens TypeScript lifecycle and `/specs-build-ui` for
any surrounding panel or control. Route a complete experience through
`/lens-studio-router`.

## Select the capability

| The experience needs… | Use |
|---|---|
| Photos (bundled or runtime textures) shown as depth-meshed spatial images, optionally browsed as a gallery | `SpatialImage` package |
| Capturing the photo first | `/specs-camera`, then hand the `Texture` to the package |
| A generic AI call or another model | `/specs-ai-remote-service` (SpatialImage already calls its gateway) |
| Mesh generation at build time | `/build-mesh` |

Spatialization is a cloud call: it needs internet and a Snap token on the
Remote Service Gateway credentials component. Without the token only the flat
photo shows. Never print, return, or commit the token.

## Load the installed package contract

Invoke [ensure-package-installed](../ensure-package-installed/SKILL.md) for
`SpatialImage` and follow its **Package documentation handoff** and evidence
contract, reading only the linked topics the task needs. RemoteServiceGateway installs as its dependency; never add a
second copy.

The prefab ships with demo scaffolding (guide, carousel, credentials warning);
the README names what to delete for your own Lens. The installed docs say
which script calls which; when they do not cover a frame or gallery member, use
the handoff's gap procedure before relying on it.

## Load-bearing rules (re-confirm before you build)

1. **One spatialization at a time.** The upstream Spatial Image docs warn that
   many simultaneous requests delay every result and that the component
   prioritizes images that are in the scene and active. Queue the next image
   after the previous one has loaded; never spatialize a whole list at once.
2. **Free what you stop showing.** Each spatialized image keeps its mesh in
   memory; destroy frames you no longer display and keep source images
   reasonably small.
3. **Background cut off or clipped** → raise the scene camera's far clipping
   plane (this is an engine camera setting, not a package fix).
4. **Flat-only result is a setup symptom, not a code bug.** Check the token, the
   device's connectivity, and the logged `Spatialization failed` line before
   changing scripts.
5. **Device type for Preview** must be Specs, and the Lens must be online.

## Verify

Preview with a real token: the first photo shows flat, then the depth mesh
replaces it and the depth eases in; no `Spatialization failed` in the Logger;
viewing from a steep angle flattens the depth and returning to the front
restores it. Confirm on device with the glasses online. Report
`package_doc_provenance` (installed version, docs read,
`installed_source_checked`, `documentation_gaps`) in the installer's evidence
contract.
