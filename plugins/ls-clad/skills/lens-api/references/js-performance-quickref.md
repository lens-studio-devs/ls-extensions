<!--
Copyright 2026 Specs Inc.
SPDX-License-Identifier: Apache-2.0
-->

# Lens Script Performance — `[HIGH]` Quick Reference (Specs)

The `[HIGH]` rules from `js-performance-rules.md` that apply to every Specs Lens script,
one line each. Apply all of them when writing scripts. The rule text, rationale, and the
`[MED]`/`[LOW]`/framework rules live in `js-performance-rules.md` — open it by rule ID
when a rule needs its detail, or for performance review and optimization work.

| ID | Rule |
|---|---|
| `CC2` | Give `@input` fields literal defaults only; initialize anything computed in `onAwake`. |
| `CC8` | Keep `onAwake` and `OnStartEvent` to setup (register handlers, cache refs, set state); defer real work to a later frame. |
| `SH1` | Keep instances under ~50 own-properties, counting `@input`s and inherited fields. |
| `SH2` | Never `delete` a property; assign `undefined`. Never redefine members on a shared prototype. |
| `SH3` | Never call `Object.setPrototypeOf` on an object in use. |
| `PF1` | Budget every per-frame cost as cost × instance count × frame rate. |
| `PF2` | Don't register `UpdateEvent` to act on change; use events, a dirty flag, or a disabled component. Put the cheap early-out first. |
| `PF3` | Cache `getWorldPosition()`/`getWorldTransform()`-style results in hot paths; each call allocates. Cache `getInvertedWorldTransform()` yourself. |
| `PF7` | Don't return a reused scratch value that callers keep across frames. |
| `PF9` | Never search the scene graph per frame or per event; build an index when structure changes. |
| `JS7` | Never use `eval` (throws in Lenses), `new Function`, `with`, `arguments`, or `Proxy` on hot objects. |
| `LC1` | Disable (`enabled = false`) instead of destroying things that are only off for now; pool them. |
| `LC4` | Load editor-only or rarely used heavy modules with an in-function `require()`, not a top-level `import`. |
| `LC7` | Defer non-trivial work in network/timer/load callbacks until interaction settles. |
| `LC8` | Cap concurrent heavy native jobs (texture decodes, remote loads, prefab instantiation). |
| `LC10` | Unsubscribe from every longer-lived emitter on destroy. |
