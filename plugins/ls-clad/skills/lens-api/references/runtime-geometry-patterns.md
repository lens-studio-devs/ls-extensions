<!--
Copyright 2026 Specs Inc.
SPDX-License-Identifier: Apache-2.0
-->

# Math Recipes — Geometry Reference

Engine-only vector recipes. Runtime line, circle, polyline, spline and spiral drawing is owned by the `RuntimeGizmos` package (below).

## DotProduct demo — angle between gaze and object

```typescript
// Shows how dot product gives the cosine of angle between two directions

function isLookingAt(camera: SceneObject, target: SceneObject, threshold: number = 0.9): boolean {
  const camForward = camera.getTransform().forward
  const toTarget = target.getTransform().getWorldPosition()
    .sub(camera.getTransform().getWorldPosition())
    .normalize()
  const dot = camForward.dot(toTarget)
  return dot > threshold  // 0.9 ≈ within ~26° cone
}
```

## ScaleBasedOnDistance — scale to maintain apparent size

```typescript
@component
export class ScaleBasedOnDistance extends BaseScriptComponent {
  @input reference: SceneObject   // the camera or anchor point
  @input baseScale: vec3 = vec3.one()
  @input scaleFactor: number = 1.0

  onAwake() {
    this.createEvent('UpdateEvent').bind(() => {
      const dist = this.sceneObject.getTransform().getWorldPosition()
        .distance(this.reference.getTransform().getWorldPosition())
      const s = this.baseScale.uniformScale(dist * this.scaleFactor)
      this.sceneObject.getTransform().setLocalScale(s)
    })
  }
}
```

## Runtime line / polyline drawing

Do not hand-roll line drawing. Invoke `/ensure-package-installed RuntimeGizmos`, read the
installed README in full, and follow its `Docs/` links for the gizmos (line, closed polyline,
circle, spline, spiral), their inputs, import paths, and how to create them from code. The
package is for debug overlays and simple line art that tracks objects; for thick, styled or
animated lines use a mesh or line package instead.
