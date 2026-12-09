<!--
Copyright 2026 Specs Inc.
SPDX-License-Identifier: Apache-2.0
-->

# Camera capture + ratio crop — engine recipe

Engine-level knowledge for a live viewfinder with freeze-frame capture and an
aspect-ratio crop. The panel and its controls are UI: build them with
[specs-build-ui](../../../specs-build-ui/SKILL.md) from the installed UIKit docs
and examples. This page holds only the camera side.

## Required assets

| Asset                 | Type                          | Purpose                                              |
| --------------------- | ----------------------------- | ---------------------------------------------------- |
| `CameraModule`        | `CameraModule`                | Live camera access                                   |
| `ImageMaterial`       | `Material` (unlit, image)     | **Base** material — the script `.clone()`s it per   |
|                       |                               | panel so each Image owns its own `baseTex`           |
| `ScreenCropTexture`   | `Texture` with                | Wraps the camera texture; ratio cycling rewrites    |
|                       | `RectCropTextureProvider`     | its `cropRect` to produce a true cropped output      |

To make the crop texture: **Asset Browser → + → Texture → Screen Crop
Texture** (the variant whose `control` is a `RectCropTextureProvider`).

## Key formulas — aspect-correct crop

```typescript
const sourceAspect = 4 / 3;
const targetAspect = ratios[idx].v;
let halfW = 1, halfH = 1;
if (targetAspect > sourceAspect) {
  // Target wider → keep full width, crop top/bottom
  halfH = sourceAspect / targetAspect;
} else {
  // Target taller (or equal) → keep full height, crop left/right
  halfW = targetAspect / sourceAspect;
}
cropRect.left   = -halfW;
cropRect.right  =  halfW;
cropRect.bottom = -halfH;
cropRect.top    =  halfH;
```

## Engine gotchas (learned the hard way)

These are the failure modes that pushed the design here — keep them in
mind if you start changing it:
- **Don't use `RenderMeshVisual` planes** for the panels. They render
  in world space and ignore `ScreenTransform`, which makes layout fight
  you. Use `Component.Image` + `ScreenTransform` on an empty
  SceneObject.
- **Do use a world-space `Canvas`** as the parent: `unitType = World`,
  `offsetUnit = World`, `setSize(new vec2(40, 30))`. That is what gives
  the child `ScreenTransform`s a cm-based coordinate system.
- **Position with `ScreenTransform.offsets`, not Transform xy.**
  `ScreenTransform` overrides the Transform's x/y every frame. Set
  `offsets.left/right/bottom/top` in cm.
- **Clone the material per panel.** Each Image needs its own
  `mainMaterial` instance so they don't share a `baseTex` — otherwise
  capturing into the right panel also replaces the left.
- **Still capture (`createCaptureSession`) is device-only.** In the editor
  no camera stream supports `Capture`. For an editor-friendly capture, use
  `Texture.copyFrame()` on the camera (or crop) texture — works in editor
  and on device.
- **Ratio = crop, not scale.** Resizing the panel without changing the
  source texture stretches the image. The right path is a
  `RectCropTextureProvider` whose `cropRect` you recompute against the
  source aspect.
- **Enable `ENABLE_BASE_TEX` on the source `ImageMaterial`.** The unlit
  preset ships with this define **off**, so a cloned material whose
  `baseTex` you set will render fully white — the texture sampler is
  simply not compiled in. Enable the define on the source material
  (`mat.mainPass.ENABLE_BASE_TEX = true` via Editor API, or toggle it in
  the material inspector). Clones inherit the define from the source.
  Symptom: live feed panels are solid white squares.
- **`Base64.decode(b64)` returns bytes directly** — assign it to a
  `Uint8Array`. Don't loop `charCodeAt` over a string; that pattern
  comes from generic JS code and is unnecessary here.
- **Only one `requestCamera()` per scene.** As soon as two scripts both
  try to own the camera (e.g. a display script *and* a composite
  service), they silently conflict and one wins. When you graduate to a
  shared / composite pattern, strip `createCameraRequest()` /
  `requestCamera()` out of the display script and let the service script
  publish the texture.
- **Composite captures need the Render Target, not the raw camera.**
  To bake virtual scene content into the captured frame, point the crop
  provider's `inputTexture` at the scene `Render Target` (what the main
  Camera renders into), not at the camera texture. The Device Camera
  Texture is already the RT's background, so the RT is "camera feed +
  everything the scene Camera drew". Capturing via
  `cropTexture.copyFrame()` then includes any UI, 3D, or overlay content
  visible to the scene Camera. Pointing a visible Image panel back at
  the same composite produces an intentional infinite-mirror feedback
  loop — a cheap way to verify the pipeline is alive.
- **Capture from the crop, not the raw camera.** When you copy a
  frame for the captured panel, copy from `cropTexture`
  (`cropTexture.copyFrame()`) so the snapshot reflects the currently
  selected ratio.
