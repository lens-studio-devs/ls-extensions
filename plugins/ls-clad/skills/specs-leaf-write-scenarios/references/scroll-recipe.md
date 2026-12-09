<!--
Copyright 2026 Specs Inc.
SPDX-License-Identifier: Apache-2.0
-->

# Tap an item inside a scroll container

No package documents this composition, so the recipe lives here. It uses only
documented Leaf and engine symbols; take the imports for `DefaultLeafInteractor`,
`getInteractables`, and `Interactable` from the installed Leaf **components**
topic, and re-check them there before copying.

- The scroll container exposes an Interactable, so scrolling is a `drag` on it.
  The scripted interactor's `drag` vector applies **per drag-update tick**, not
  as a total displacement, so use a small vector and loop.
- Items outside the visible window exist in the scene but are not scrolled into
  view. Test visibility with `ScreenTransform.containsWorldPoint()` before you
  `trigger` an item.
- Bound the loop and fail with a clear error; never loop forever.

```typescript
const interactor = new DefaultLeafInteractor()
const scrollView = getInteractables().find(
  (i) => i.getSceneObject().name === "ScrollWindow", // confirmed in the scene snapshot
)
const scrollViewST = scrollView.getSceneObject().getComponent("ScreenTransform")

let target: Interactable | undefined
let attempts = 0
while (isNull(target) && attempts < 50) {
  attempts++
  await interactor.drag(scrollView, vec3.up(), 100)
  target = getInteractables().find((i) => {
    if (i.getSceneObject().getParent()?.name !== "TargetItem") return false
    const st = i.getSceneObject().getComponent("ScreenTransform")
    return !isNull(st) && scrollViewST.containsWorldPoint(
      st.localPointToWorldPoint(new vec2(0, -1)),
    )
  })
}
if (!target) throw new Error("Item not found after scrolling")
await interactor.trigger(target)
```

Replace `"ScrollWindow"` and `"TargetItem"` with names confirmed in the scene
snapshot. For a reach-sensitive scroll, use the inverse-kinematics interactor's
`drag` instead (its delta is a total displacement, per the installed docs).
