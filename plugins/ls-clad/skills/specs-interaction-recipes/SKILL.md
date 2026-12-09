---
name: specs-interaction-recipes
description: All Specs hand-interaction guidance — InteractionKit (IK) + GestureModule. Load for ANY hand interaction — buttons, hover, tap, swipe, throw, spring-returning grabs, pinch-pull, palm-tap menus, phone-controller switching, inventing a new gesture, or debugging 'my IK event listener isn't firing'. Includes the init-order rule — IK / `HandInputData` / `GestureModule` subscriptions must bind inside `OnStartEvent`, not `onAwake`.
user-invocable: false
---
<!--
Copyright 2026 Specs Inc.
SPDX-License-Identifier: Apache-2.0
-->

# Interaction Recipes — Specs Hand Interactions

This skill selects the interaction capability and carries version-independent
interaction design guidance. It holds no code: InteractionKit's API and source
live in the installed package (docs first), its **working examples live in the
companion package `InteractionKitExamples`** (InteractionKit itself ships no
example scripts; its docs carry minimal snippets only), and `GestureModule`
lives in the installed `StudioLib.d.ts`.

Load `/lens-api` for generic Lens TypeScript lifecycle, decorators, and events.
Route real UI controls (buttons, toggles, sliders, panels) to `/specs-build-ui`.

## Load-bearing rules

1. **Subscribe in `OnStartEvent`, not `onAwake`.** Get or create components and
   read singletons in `onAwake`; add listeners to InteractionKit events, hand
   pinch events, and `GestureModule` events inside
   `createEvent("OnStartEvent").bind(...)`.
2. **Build on InteractionKit targeting when an object is the target.** Its
   editor-preview interactor fires the same events as hands on device, so do
   not add a manual touch mock on top — that double-fires in the editor.
3. **Mock the editor only for what the editor cannot produce.** Raw
   hand-tracking and `GestureModule` events never fire in Lens Studio Preview;
   a gesture built on them needs a touch-drag → camera-relative 3D mock
   (vertical drag = depth, Shift + vertical = height). An
   InteractionKit-targeted gesture that needs depth the editor mouse cannot give (pull toward/away) may add a depth-only mock in the editor
   branch; never mock the trigger events themselves.
4. **Keep one Interactable per interactive object**, with a collider, and make
   independently tappable elements siblings rather than nested — nested
   targets also deliver events to their ancestors.
5. **Space adjacent tappables apart** so their hit zones never overlap (gap or
   padding of at least ~1.5× the larger control's width, center to center).
   When a co-located control "doesn't respond", suspect an overlapping
   neighbor before the wiring.
6. **Remove occluding colliders.** A large collider between the viewer and a
   target (wall, floor slab, environment mesh) blocks ray and editor-mouse
   targeting while direct touch still works; disable colliders that serve no
   physics purpose.
7. **Track motion with the wrist, test containment with the fingertips.**
   Fingertips jitter as fingers open and close; use the index/thumb midpoint
   only to test whether the hand is inside a grab volume.

## Load the installed package contract

Invoke [ensure-package-installed](../ensure-package-installed/SKILL.md) for
`InteractionKit` and follow its **Package documentation handoff** and evidence
contract. Load only topics needed by the selected capability.

## Select the capability

| The experience needs… | Use |
|---|---|
| Designer-configured hover/pinch reactions on one object (tweens, toggles, audio, video) with no code | `InteractableHelper` package |
| Real UI controls, panels, scrolling, text entry | `/specs-build-ui` |
| A working reference for an InteractionKit + UIKit composition (menus, grids, carousels, a modal, a swipeable card deck, a chat list, manipulation feedback) | `InteractionKitExamples` package — ensure it, study and trim; never treat as a component library |
| Tap, drag, manipulate, hover feedback on an object | `Interactable` / `InteractableManipulation` / the feedback helpers, per the installed InteractionKit docs (`components`, `examples`) |
| Swipe an object or card under the hand (gallery, deck, carousel) | The deck and carousel examples in `InteractionKitExamples`: manipulation start/end position of the swiped object, then the accumulate-and-classify rule below |
| Swipe in free space, pinch-pull-release with spring return and throw, full-fist grab with axis lock | Compose from the building blocks below on InteractionKit events (`InteractionKitExamples` has no free-space gesture; do not look for one) |
| Pinch anywhere in space with a continuous point (sketching, tap-to-spawn) | Subscribe to the active interactor's own trigger events and read its world point; do not wrap the world in an invisible collider |
| A gesture none of these cover | Compose from the building blocks below |
| Placement on real surfaces | `/specs-world-query` |

For InteractionKit, `InteractableHelper` and `InteractionKitExamples`, run
[`/ensure-package-installed`](../ensure-package-installed/SKILL.md) and follow its
**Package documentation handoff**: InteractionKit's docs first (`cheat-sheet`,
then `components` and `examples`). When the docs do not show the pattern, the
working example is in `InteractionKitExamples`, not in InteractionKit: list its
scripts with `source: true`, read the one that matches, and record both packages
in `package_doc_provenance`. An empty `match: "Examples/"` listing on
InteractionKit is expected, not a gap. Inside a full build an examples package is
installed only when the plan selected it
([`specs-plan-experience`](../specs-plan-experience/SKILL.md), "Specs packages
before custom code"): workers cannot install, so when a pattern routes to an
examples package the plan did not select, report that as a documentation gap
instead of writing the pattern from memory. Outside a build, ensure
`InteractionKitExamples` first (installing it adds a package and its demo prefab
to the project; it does not auto-instantiate). Write the
experience's script from those, never from memory, and type-check every
`InteractionKit.lspkg/...` import against the installed package.

An interaction adds at most one script file. It never replaces any
experience-builder phase (assets, UI, main script, bootstrap).

## Building blocks for new gestures

- **Accumulate while pinching, classify on release.** From pinch-down, sample
  the hand (or drag) position every frame and keep the displacement of largest
  magnitude from the start point; at pinch-up classify that accumulated vector.
  Never classify a release-time delta: by then the hand has returned toward the
  start (the "hook" at the end of a fast swipe) and an interactor's
  start-relative delta reads zero, so the swipe is never detected.
- **Spring return.** Animate back to rest with a spring; record the release
  velocity for throw momentum.
- **Cone of acceptance.** Classify a direction only when the dominant axis
  exceeds the others by a strictness factor (~1.3) to reject diagonals; loosen
  the vertical check for push/pull because arms arc while pushing.
- **Time gate.** Treat a pinch shorter than ~0.75 s as a transient gesture
  (swipe) and a longer one as sustained (drag).
- **Camera-relative motion.** Express hand and mock deltas in the camera's
  flattened right/forward frame so gestures read the same in any facing.
- **Sustained pinch-hold surfaces** (draw pads, paint boards) are not
  manipulation hosts: configure them so a hold registers as a trigger, and
  verify in Preview and on device that the action fires for the whole hold.

## Verify

1. Real type-check passes with every package import resolved.
2. Preview: exercise hover, trigger, drag, and release on every interactive
   object and confirm each handler fires exactly once per action.
3. Composite gestures: exercise the editor mock, including the Shift axis.
4. On device: exercise every interactor the lens uses.

Report `package_doc_provenance` (installed version, docs read,
`installed_source_checked`, `imports_verified`, `documentation_gaps`) for each
package used, using the installer’s evidence contract.
