<!--
Copyright 2026 Specs Inc.
SPDX-License-Identifier: Apache-2.0
-->

# Lens Script Performance Rules

Rules for writing fast Lens Studio TypeScript/JavaScript. Each rule has a stable ID
(`CC1`, `PF3`, …) so reviews and fix notes can cite it ("violates `PF3`"). The `[HIGH]`
rules for everyday scripts are summarized in `js-performance-quickref.md`. For asset,
rendering, and profiling guidance see `performance.md`; for measuring a Specs Lens
before optimizing, see `ls-clad:specs-lens-perf-attribution`.

**Scope: Specs Lenses.** These rules describe the scripting engine and hardware on
Specs, and their costs were measured there. Phone (Snapchat) Lenses run on different
JavaScript engines: the general advice — fewer native calls, fewer per-frame allocations,
event-driven updates, disable instead of destroy (`CC`, `PF`, `LC`) — still holds, but the
object-shape and inline-cache rules (`SH1`–`SH7`, `PF6`, `NB8`) are Specs-specific; don't
apply them to phone Lenses.

Rules marked **(framework)** matter mainly when you write shared, widely-instantiated, or
subclassed code — reusable components, interaction or UI libraries, event dispatchers. A
one-off game script can usually skip them.

## Severity

- **`[HIGH]`** — real device cost at scale, or a correctness footgun. Apply always; a
  `[HIGH]` rule also marked **(framework)** applies only to framework code.
- **`[MED]`** — matters in hot paths or high-instance-count components. Apply when relevant.
- **`[LOW]`** — micro; only inside a measured tight loop. Don't contort code for these.

## Prime directive

Three costs dominate, and the engine cannot optimize any of them away:

1. **Native calls are a fixed tax.** Every crossing into engine code —
   `getWorldPosition()`, `.bind()`, `createEvent()`, `Object.defineProperty` — costs several
   microseconds of call overhead on device, regardless of how trivial the work is.
   *Eliminate the call (cache the result); don't try to make the call cheaper.*
2. **Allocations are real.** There's no escape analysis. Every `new`, array literal, and
   object literal is a heap allocation that feeds GC pauses.
3. **Property access is fast only when shapes stay stable and small.** Instances with a
   consistent shape and fewer than 64 own-properties get the inline-cache fast path;
   crossing 64, `delete`, or diverging shapes pushes access onto a slower path — and a
   *computed-key* read (`obj[key]`) skips the per-site cache entirely regardless of shape
   (see `SH1`–`SH7`).

→ **Minimize native calls, minimize allocations, keep object shapes stable and under ~50
properties.** Almost every rule below is one of these three.

A fourth lever is *scheduling*: **you also control when costs land.** The same work is free
at idle and a dropped frame mid-interaction, and async completions (network responses,
timers, decode/load callbacks) land on whatever frame they happen to fire — by default, the
worst one. Deferring, coalescing, and capping work are as powerful as eliminating it
(`LC7`, `LC8`, `PF9`).

**Why allocations hurt more than they look.** Allocation itself is cheap, but the garbage
collector reclaims short-lived objects in stop-the-world pauses. Each pause lands inside
whatever frame triggered it, and on Specs — with far less CPU and memory bandwidth
than a development machine — those pauses are long enough to drop frames and to stretch
Lens launch. Don't judge cost by preview timing on your computer; measure on device.

### Which cadence does a cost live at?

Before accepting a cost, ask how often it is paid — that sets its real multiplier.

| Cadence | Paid when | Multiplied by | Rule families |
|---|---|---|---|
| **First module load** | The first time a class's module loads | Number of *distinct* `@component` classes and the modules they import | `CC10`, `CC15`, `CC16`, `LC4` |
| **Per-component creation** | Every instance created | Number of *instances* | `CC`, `SH1`–`SH4` |
| **Runtime access** | Every method call / property read on a live component | Accesses per frame × frame rate × live instances | `PF`, `SH5`–`SH7`, `JS` |

Module load and per-component creation dominate **Lens launch time**; runtime access
dominates **frame drops**.

---

## CC — createComponent / setup-time

Paid once per instance, on the createComponent hot path. Multiply every cost by your
expected instance count (lists and grids hit 50–200+).

- **`CC1` `[MED]`** — Minimize `@input` count; group related inputs. Each `@input` is one
  native property write per attach. Where the inspector allows, group into a typed
  sub-object (`@input config: { x: number; y: number }`) for one crossing instead of N.

- **`CC2` `[HIGH]`** — `@input` defaults must be **literals**. Only literal defaults are
  honored: numbers, booleans, strings, arrays, and `new vec2/3/4(...)`. A non-literal
  initializer is **silently dropped** — the field binds `null` (`0`/`""` for value types) and
  your factory never runs.
  (Even a literal default is only the Inspector default; the runtime value is whatever is
  serialized on the component — see the `@input` note in `SKILL.md`.)
  ```ts
  @input count: number = 5;              // OK — literal
  @input tint: vec4 = new vec4(1,1,1,1); // OK — vec constructor
  @input mat: Material = buildMaterial(); // BUG — never runs; binds null. Init in onAwake().
  ```

- **`CC3` `[MED]`** — Don't allocate host values in plain field initializers of
  high-instance components. `scratch = new vec3(0,0,0)` runs on **every** attach. Create a
  per-instance scratch lazily on first use, and hoist a constant shared value (`CC14`, built
  lazily per `CC16`). Don't turn private or scratch state into an `@input` to avoid the
  allocation — inputs are still bound per instance (`CC1`) and become editable, serialized
  scene state. (An `@input`'s own `= new vec3(...)` literal is not an allocation: the
  component compiler turns it into the serialized default and never runs it.)

- **`CC4` `[MED]`** — Mark optional reference-type `@input`s `@allowUndefined` (or declare
  them optional with `?`). A reference-type input with neither gets a runtime "not
  provided" check per attach; a default value does not skip it. Value-type inputs
  (numbers, booleans, strings, vec/mat/quat, arrays) always bind a value and get no check.

- **`CC5` `[HIGH]`** **(framework)** — Don't eagerly build per-instance accessor/wrapper
  fields; make them lazy getters. A `field = factory()` initializer like
  `x = this.xEvent.publicApi()` runs **once per field, per attach** and adds **one
  own-property per field** (which feeds the `SH1` 64-prop cliff). The per-attach work scales
  with what the factory does: if it calls `.bind()` or `Object.defineProperty` (heavy native
  calls — see the Prime directive and `CC6`), N fields cost N× that; even when the factory is
  a cheap cast, the own-property count alone is the cost on a high-field class. Defer with a
  lazy getter so unused accessors cost nothing and don't inflate the instance shape.
  ```ts
  private _onHoverEnter?: PublicApi<InteractorEvent>;
  get onHoverEnter() {
    return this._onHoverEnter ??= this.onHoverEnterEvent.publicApi();
  }
  ```
  This trades a cheaper attach for a slower read: getters are never inline-cached (`SH7`).
  That is the right trade for subscription accessors read a handful of times; it is the
  wrong one for anything read per frame.

- **`CC6` `[MED]`** — Don't `.bind()` handlers in field initializers or constructors.
  Each `.bind()` is a native call. Bind at the point of registration (in `onAwake`), and
  only for handlers you actually register. Arrow class fields (`onClick = (e) => …`) are
  **not** cheaper — they allocate a fresh closure per instance.

- **`CC7` `[MED]`** — Bind only the events you use. `createEvent(...).bind(...)` is a
  native call + closure allocation + (for per-frame events) a dispatch slot. Register
  lazily when a feature turns on; `removeEvent` when it turns off.

- **`CC8` `[HIGH]`** — Keep `onAwake` light. It runs synchronously on the createComponent
  hot path — for every enabled component, before the Lens shows anything. Do setup only:
  register handlers, cache refs, set state. Note that `OnStartEvent` still runs inside the
  **first frame**, so moving work there does not take it off the launch path; to do that,
  defer it to a later frame (a `DelayedCallbackEvent`, first use, or spread across frames —
  `LC3`, `LC5`).

- **`CC9` `[MED]`** — Flatten deep inheritance chains for hot or high-instance components.
  Each level adds a module load, a parent initializer call, and more per-instance state —
  and at runtime, inherited methods and accessors reached through several prototype levels
  may miss the inline cache on every call (`SH7`). Prefer composition or fewer larger classes
  for anything instantiated a lot or dispatched per frame. (Rarely-instantiated UI
  components: a deeper hierarchy is fine.)

- **`CC10` `[MED]`** — Flatten imports; avoid barrel re-exports in hot-path components.
  The first attach loads the module and **all** transitive imports. A convenience barrel
  can pull in far more than needed.

- **`CC11` `[MED]`** — Spawn many identical instances from **one** `@component`, not N
  classes. For a grid of 100 buttons, instantiate from a single class — per-instance
  createComponent is cheaper than per-class first-load amortization.

- **`CC12` `[LOW]`** — Keep `@hint` strings short; move long docs to TSDoc. Hint text is
  embedded verbatim in the compiled component; TSDoc comments don't ship to runtime.

- **`CC13` `[MED]`** — Prefer a plain owned class over a helper `@component`. Each
  `createComponent` is a native crossing **plus** a ScriptComponent (its own `onAwake`/`onStart`/
  destroy lifecycle) added to the SceneObject — multiplied by instance count. If a helper
  needs no scene attachment or engine lifecycle, make it a plain class the owner constructs with
  `new` and drives from its own lifecycle. Keep it a separate *object* (don't fold it into the
  owner if that pushes the owner over `SH1`'s 64-prop cliff) — just not a separate *component*.

- **`CC14` `[MED]`** — Hoist constant per-instance data to module/class scope. Lookup tables,
  transition tables, state maps, and config objects that are identical across instances should be
  one shared `const`, not rebuilt in a field initializer, constructor, or per call. A
  per-instance `new Map([...])` or fixed-shape nested object literal is N× the allocation for one
  shared table; resolve any genuinely per-instance cells separately. (See also `CC3`, `PF4`.)

- **`CC15` `[MED]`** **(framework)** — Discriminate by a field, not `instanceof` a concrete
  class. `x instanceof SomeClass` walks the prototype chain at runtime (more work than a field
  read + compare), and it forces a **runtime `import` of `SomeClass`** into this module —
  dragging that class's whole module subtree onto your load graph (`CC10`), even for callers
  that never need it. Prefer a discriminant the type already carries — a `kind`/`type`/`mode`
  enum or bit-flag (`x.inputType & Type.Hand`) — and if you still need the class for a cast,
  use a type-only `import type` (compile-erased). Most impactful in base classes and
  widely-loaded modules. **Match the predicate to `instanceof`'s exact semantics:** use
  `field === Mode` when the class maps to a single value; use `& Flag` only when the field is a
  genuine flag-set and you mean "includes this flag." A bitwise test against a *combined* value
  (e.g. a mode of `A|B`) silently over-matches and changes behavior. A cousin of this trap: an
  import kept only to call `SomeClass.getTypeName()` is a **value** import — `import type`
  won't erase it. Replace it with the typename string literal (or a brand/discriminant check)
  so the class's module subtree stays off your load graph.

- **`CC16` `[MED]`** — No heavy work at module scope. `export const x = Heavy.getInstance()`,
  large literal/lookup tables, `requireAsset(...)`, and `new vec2/3/4(...)` constants declared at
  module top-level all run at **module evaluation** for everyone who imports the file —
  transitively, and even if never used on device. Construct singletons lazily (first-use getter),
  gate debug constants behind a module-scope `const DEBUG = false` (`JS8`), and move `requireAsset` to the point of use (a
  top-level `requireAsset` miss also throws at import — see `SKILL.md` Common Gotchas). Also bake
  **derived** constants: a module-scope converter call (color conversion, string parsing) is
  interpreter work plus native crossings at load for every importer — fold the result into a
  plain literal and build wrapper objects (vecs) lazily at first use. (Extends `CC10`/`LC4`.)

- **`CC17` `[MED]`** — Style materials by cloning a pre-styled **donor**; value-gate uniform
  writes. `material.clone()` is comparatively cheap (shares the shader; copies property slots),
  but every `pass.<uniform> = v` write is a native crossing that is **never inline-cached** —
  the pass is a host object, so each write re-resolves the property by name. Pushing the same
  N-write style payload into each of M identical instances costs M×N crossings; cloning one
  pre-styled donor material costs M clones plus only the per-instance deltas (size/corner/
  opacity). Keep a JS-side last-value cache on uniform writes (the engine batches dirty state
  render-side, but the crossing is paid per write), and precompute per-state uniform values
  once per style — not per instance, and not per transition.

---

## SH — object shape & inline caches

Lifetime costs — the penalty outlasts the operation that caused it. Dictionary mode
(`SH1`/`SH2`) is permanent; shape thrash (`SH4`/`SH5`) re-caches on every shape change;
`SH3` invalidates inline caches that must re-warm.

- **`SH1` `[HIGH]`** — Stay under ~50 own-properties per instance; the hard cliff is 64.
  Crossing 64 flips the instance into permanent **dictionary mode**: method/inherited-member
  dispatch *through that instance* loses its inline-cache fast path (roughly 2× slower on
  device), though own-field reads stay cached. (A `delete` or property-redefine can
  additionally drop it to a worse tier where even own-field reads miss — `SH2`.) Count
  `@input`s + fields + engine-injected props together — **across the entire inheritance
  chain**: base-class fields land on the same instance, so a leaf class that looks small can
  cross the cliff on inherited fields alone. Near the limit: group fields into sub-objects
  (`this.config.x`), lazy-init rarely-used fields, or split the class.

- **`SH2` `[HIGH]`** — Never `delete obj.key`, and never `delete`/redefine a member on a
  **shared prototype**. On an instance, the *first* `delete` converts it to a (cacheable)
  dictionary — already disabling that object's *inherited*-member reads — and a *second*
  `delete` or a property-redefine drops it to an uncacheable tier where even its own field
  reads miss the cache for life (worse than the 64-cliff in `SH1`). Far worse: doing this to a
  **shared prototype** (e.g. monkey-patching a base class after it's in use) slows inherited
  reads for **every instance** that inherits from it — a stealthy, class-wide regression with
  no visibly-fat object to find. Assign `undefined` to clear a value; fix prototype shape at
  definition time.

- **`SH3` `[HIGH]`** — Never `Object.setPrototypeOf` an object after it has been used. It
  **invalidates inline caches across the affected prototype** (reads fall to the slow path
  until they re-warm) — not a dictionary-mode conversion, but a measurable per-call
  regression. Set prototypes at construction; compiled `@component` classes already do, so
  don't add your own.

- **`SH4` `[MED]`** — Initialize fields in the same **order** and with the **same key set**
  across all instances. Divergent property-add orders — or a key present on some instances and
  absent on others — create divergent hidden classes (no inline-cache sharing). *Value type is
  not a shape axis:* a shape transition keys only on property **name + attributes**, never on
  the stored value's type. So reassigning an existing field across types (`undefined → number`,
  int → object) never reshapes the instance or invalidates a cache — the cost of writing a
  fractional/large number is **boxing** (`PF6`), not a reshape; don't contort field types for
  "shape" reasons. (What *does* cost: a field sometimes **absent** vs always
  **present-and-null** is a real name-set divergence — which is why the `T | null` rule below
  matters.)
  *Lazy-filled containers:* when a fixed container has slots you fill on demand, still
  declare **every** slot up front and init it to `null` — type the field `T | null` (the
  union *including* `null`), **not** an optional `field?`, and **not** an accreting `{}`.
  Optional/absent keys and runtime key-insertion give instances divergent shapes; a
  fully-populated `null`-init container keeps one hidden class while you fill slots in place
  with a static `slot ??= new T()` (`SH6`). Type the field directly as `T | null` rather than
  wrapping it in a mapped type (`{[K in keyof X]: X[K] | null}`) — the mapped type obscures
  the shape and tends to drag in a cast at the fill site.

- **`SH5` `[MED]`** **(framework)** — Keep shared framework methods monomorphic. The Lens JS
  engine's inline cache holds one shape per access site, so a method that reads `obj.x` across
  several instance shapes doesn't settle into a "megamorphic" state — it **thrashes**,
  re-caching on each shape change so the access never settles into a hit. Keep receiver
  shapes uniform; don't add subclass-specific own-fields beyond what a shared parent or
  dispatcher expects.

- **`SH6` `[MED]`** — Read a known-shape object's fields by **static name** (`obj.onHoverEnter`),
  not by a **computed/runtime key** (`obj[key]`). A static member access is a per-site
  **inline-cached** fixed-offset read; a variable subscript is a generic by-name lookup with
  **no per-site cache**, paid on every call (this holds in the interpreter too — the cache is
  not a JIT feature). A *literal* subscript `obj["onHoverEnter"]` is identical to
  `obj.onHoverEnter` — that's the `NB2` non-issue; the cost is specifically a *variable* key.
  **The DRY trap (this is the one that bites):** when you have N near-identical accesses over a
  *fixed, statically-known* key set, a generic `get(key) { return this._slots[key] }` helper or
  a `for (const k of keys) obj[k]…` loop *looks* cleaner but silently turns every cached read
  into an uncached one (and usually forces a cast). Write the N explicit static accesses —
  verbose but cacheable. Normal DRY instinct is inverted here: more lines, faster code. Reserve
  computed-key indexing for genuinely **open / data-driven** key sets, and for those prefer a
  `Map` over a plain object.
  ```ts
  // Cacheable — one static access per lazy event
  get onHoverEnter() { return this._events.onHoverEnter ??= new Event(); }
  get onHoverExit()  { return this._events.onHoverExit  ??= new Event(); }

  // Uncacheable — every call is a by-name lookup
  private ev(key: keyof Events) { return this._events[key] ??= new Event(); }
  ```

- **`SH7` `[MED]`** — Keep getters/setters and deep inherited lookups off per-frame paths.
  A `get`/`set` accessor is **never** inline-cached: every read runs the full lookup plus a
  function call, several times the cost of a plain field read. The inline cache also covers
  only shallow lookups — an own property or one close to the instance on the prototype
  chain — so inherited methods and accessors several levels up (a component five classes
  deep calling a base-class method) can miss on every call too. In hot paths, read the
  backing field directly or copy the accessor's value into a local once (`PF5`); expose
  per-frame state as a plain field rather than a getter; keep the hierarchy of per-frame
  components shallow (`CC9`). Accessors are fine on cold paths — this is not a reason to
  remove a clean public API, only to avoid calling it in a loop.

---

## PF — per-frame / hot paths

The tightest budget. Cost is multiplied by instance count **and** frame rate.

- **`PF1` `[HIGH]`** — Count instances × frame rate before accepting any per-frame cost.
  At 45 fps a frame is ~22 ms; at 60 fps, ~16.6 ms. A 100 μs `UpdateEvent` handler × 50
  instances = 5 ms (a quarter of a 45 fps frame); × 200 = 20 ms, leaving nothing for
  rendering. A "harmless" cost becomes your frame-rate ceiling at scale.

- **`PF2` `[HIGH]`** — Don't register `UpdateEvent` if you only act on change. Prefer
  `OnEnableEvent`/`OnDisableEvent`, interaction events (hover/trigger callbacks), a
  dirty-flag gate (`if (!this._dirty) return;`), or a lower-frequency
  `DelayedCallbackEvent`. If "what changes vs last frame?" is "nothing unless X," it
  should be event-driven, not unconditional. And when a per-frame body *does* have an idle/early
  exit, put the cheap gate **first** — never compute then discard (e.g. don't rebuild a frustum or
  world transform and *then* check `if (!scrolling) return`).
  **Gate as far upstream as possible** — each step up the dispatch chain saves everything
  downstream. In order of preference:
  1. Don't subscribe at all. Components with **no** update-type events are skipped by the
     engine's frame walk entirely. **(framework)** A base class can bind an overridable
     per-frame hook only when a subclass actually overrides it:
     `if (this.update !== Base.prototype.update)` — this breaks if a subclass assigns the
     hook dynamically after awake.
  2. Disable the whole **component** while idle — `enabled = false` removes it from the
     frame walk (zero per-frame cost, JS state retained).
  3. Keep the event disabled while clean (toggle `event.enabled` from the dirty-flag's
     setter). Cheap but **not** free: a disabled event keeps its component in the frame
     walk, which still pays per-dispatch overhead. (An accessor-backed dirty flag breaks if a
     subclass redeclares it as a plain field.)
  4. Early-out first inside the callback (frame walk + one native→JS entry per frame).

- **`PF3` `[HIGH]`** — Cache value-type getter results in hot loops. `getWorldPosition()`,
  `getLocalRotation()`, `getWorldTransform()`, and friends allocate a **fresh**
  `vec3`/`quat`/`mat4` every call (value types aren't cached natively). Cache the value if
  it's stable across iterations, or reuse a scratch/output instance.
  (`SceneObject`/`Transform`/`Component` refs are cached natively — those are cheap; see
  `NB1`.) Worst of the family: `getInvertedWorldTransform()` recomputes a full inverse on
  **every call** even when nothing moved. Cache it yourself and invalidate on transform change.

- **`PF4` `[MED]`** — Don't allocate per frame. No `new vec3()`, array/object literals,
  `.map`/`.filter`/`.slice`/`.concat`, in-loop string building, or `JSON.*` inside
  `UpdateEvent`. Aim for **≤1 allocation per frame per component**. Use scratch instances
  mutated in place; hoist closures out of loops.

- **`PF5` `[MED]`** — Cache a value read many times within a method to a local. One
  property read instead of N. For `vec`/`quat` `@input`s, copy the scalar components out
  once and reuse the numbers.

- **`PF6` `[MED]`** — On Specs, storing a non-small-integer number is itself an
  allocation. Small integers and "round" values are stored inline, but most fractional floats
  and large timestamps/ids are boxed — an extra heap allocation each time they're written to
  an object/component field or array element. In hot per-frame paths, prefer integers, and
  don't rewrite large/float numeric fields every frame when a cached value or int works.
  (Magnitude unmeasured; device-dependent.)

- **`PF7` `[HIGH]`** — Don't pool/scratch a return value that callers **retain**. `PF3`/`PF4` say
  reuse scratch — but only for values consumed *within* the call/frame. Many getters and builders
  are contracted to return a **fresh, owned** value (vec3/quat/hit-info/event object) that a caller
  stores across frames (`getWorldPosition`, closest-point helpers, hit-info/event builders).
  Replacing such a return with a reused scratch silently aliases *every* caller's stored copy — a
  stealthy correctness bug. Before pooling a return value, grep the callers: if any retains it past
  the call, keep the return fresh and pool only the **intermediates**.
  *Exception — the dispatch-loop firewall* **(framework)**: you MAY reuse+mutate **one** object
  across an internal multi-phase dispatch loop **iff** the boundary that hands it to external
  subscribers makes a **fresh per-emission copy** (e.g. `invoke({...args, target: this})`). Then
  retainers hold their own copy, not your reused object. The per-emission copy is
  **load-bearing** — don't later forward the reused object straight to subscribers, or every
  cross-frame retainer silently reads mutated/stale fields. Before adopting: confirm the
  per-emission copy exists, and grep for retainers of the exact fields you mutate.

- **`PF8` `[MED]`** — A reused scratch must be **re-entrancy-safe**. A module- or instance-level
  scratch array/object reused across a call is corrupted if that call can re-enter synchronously —
  e.g. an event-dispatch loop whose handler re-dispatches (a nested `dispatch()`), or a callback
  that triggers another use of the same scratch. On re-entrant paths use a small depth-indexed pool,
  or allocate per call. (Also: when caching a per-frame value to skip recompute, populate the cache
  **before** its consumer reads it — caching in a callback that fires *after* the per-frame consumer
  leaves a stale first frame.)

- **`PF9` `[HIGH]`** — Discovery never runs per-frame; processing stays proportional to the
  change set. *Discovery* — searching the scene graph for components or names (recursive
  `getChild`/`getComponents` walks, name searches) — is cacheable by definition: do it at
  structure-change time into a maintained index, never on a per-frame or per-event path (a
  hover/scroll handler rescanning a content subtree of hundreds of objects dominates the
  frame). *Processing* — iterating items to update or check them — should be proportional to
  what changed or what's visible, not to total content: use range/dirty culls so cost tracks
  the change set. Full passes are legitimate when everything genuinely changes each frame
  (simulations, active tween pools) or as the cull gate itself — but then the per-item body
  must be flat: field compares only, native reads hoisted, no allocations, and budgeted via
  `PF1` (items × rate). If a full pass is unavoidable and N is large, amortize it across
  frames. (`LC6` is the init-time case of the same rule.)

- **`PF10` `[MED]`** — Repeated work can be load-bearing: audit the consumers of "redundant"
  work before removing it. Converting an every-frame native write to write-on-transition (or
  deduplicating any repeated effect) changes *when* the effect happens, and that can be a
  contract change. The repetition may be (a) the only path by which config changes propagate —
  every input the written value derives from now needs a dirty flag, or its setter silently
  stops taking effect; (b) self-healing against external mutation of the written state; (c)
  initialization for a late-created target — never latch an "applied" flag while the target is
  null. `PF7` is this same audit for return values; this is it for side effects.

- **`PF11` `[MED]`** — Vector/quaternion **methods** are native calls. `v.add()`, `.sub()`,
  `.normalize()`, `.cross()`, `.dot()`, `.uniformScale()` and friends are host-bound functions:
  each call is a native crossing, and each vector-returning call allocates a fresh wrapper —
  vec math is **not** plain JS arithmetic. A geometry routine chaining ~80 vector ops costs ~80
  crossings + ~70 allocations *per invocation*, before its body does anything else. In hot paths,
  copy `.x/.y/.z` into locals once, compute with scalar number math, and write the result back in
  one step (or mutate a scratch instance — `PF4`, with the `PF7`/`PF8` caveats). Outside hot
  paths, keep the readable vector form (`NB6`).

- **`PF12` `[MED]`** **(framework)** — On hot dispatch paths, check for subscribers **before**
  building the payload. Constructing event payloads (object spreads, per-phase copies,
  `stopPropagation` closures) and walking ancestor/route chains *before* asking whether anyone
  listens makes every emission cost full price even when it goes nowhere — and per-frame
  emissions (hover/drag/update events) pay it every frame. Gate on a listener count (or
  equivalent) first and build the payload after; resolve ancestor/route lookups once at
  registration time, not per event.

---

## JS — language idioms

Apply inside hot paths. Outside them, readability wins — most of these are `[LOW]`.

- **`JS1` `[MED]`** — Prefer indexed `for` over `.forEach`/`.map`/`.filter`/`.reduce`/
  `for...of` in hot paths. Each is a native call plus one callback invocation **per element**
  — several times slower than an indexed loop. **Caveat — unsafe when the collection is
  mutated during iteration** (e.g. event-subscriber dispatch where a handler may
  `add`/`remove`): an indexed `for` that re-reads `length` loops forever on
  add-during-dispatch, and an in-place `splice` skips the next element in an indexed `for`
  **and** in `forEach` alike. On such paths, iterate a snapshot (`const subs =
  this.subs.slice()`, then index `subs`) — or iterate backwards when handlers only remove
  themselves.
  **Sets/Maps can't be indexed** — `for...of` over them allocates an iterator per loop, so it's
  roughly allocation-parity with `forEach`'s closure (the win is only the per-element call).
  When the hot operation is *traversal*, store an array and maintain it at mutation time
  (registration/unregistration), even if a Set also exists for membership — pay on the cold
  side to keep the hot side flat.

- **`JS2` `[LOW]`** — `arr.slice()` over `[...arr]` / `Array.from(arr)`. Build a `Set`
  once for repeated membership tests instead of `indexOf`/`includes` in a loop. Always
  pass a comparator to `sort` (default sorts as strings).

- **`JS3` `[LOW]`** — Hoist `RegExp` literals to module scope; `'' + n` over `String(n)` /
  `n.toString()`. (`'a' + 'b'` and `'a'.concat('b')` are equivalent for small strings; `+=`
  only wins when building *large* strings, where long results use a buffered append.)

- **`JS4` `[LOW]`** — Don't call `Object.keys`/`values`/`entries`, `Object.assign`,
  `Object.freeze`, or `Object.defineProperty` per frame or per attach. Cache key lists;
  freeze shared constants once at module scope.

- **`JS5` `[LOW]`** — `(x | 0)` / `~~x` over `Math.floor` for int truncation (non-negative
  values within 32-bit range only); `a > b ? a : b` over `Math.min`/`Math.max` of two args;
  `x * x` over `Math.pow(x, 2)`. Tight loops only.

- **`JS6` `[MED]`** — Avoid `async`/`await`, `new Promise`, generators, and `throw` for
  control flow in hot paths. Each `await` costs several microseconds; each `throw` costs far
  more (stack trace allocation). Use callbacks and sentinel returns.

- **`JS7` `[HIGH]`** — Never use `eval`, `new Function`, `with`, the `arguments` object,
  `structuredClone`, or `Proxy` on hot objects. `eval` is **disabled in Lenses** — calling
  it throws `Use of \`eval\` is not allowed`, so it is a hard failure, not a slow path.
  `new Function` is **not** blocked but compiles source on every call. `Proxy` makes every
  property access an order of magnitude or more slower. Use rest params `(...args)` instead
  of `arguments`.

- **`JS8` `[LOW]`** — Gate verbose/debug logging on hot or per-event paths behind a
  module-scope `DEBUG` constant. `console.log(`…${x}…`)` / `print("a " + b)` builds the string (and any `+`
  concatenation) **before** the logger decides whether to emit it — so a suppressed log still
  pays the string allocation every call. Wrap in `if (DEBUG)` (with `DEBUG` a module-scope
  `const`) for anything on an update / dispatch / loop path.

---

## LC — lifecycle & scale

- **`LC1` `[HIGH]`** — Disable, don't destroy, for "off right now." `enabled = false`
  skips dispatch and costs ~nothing while off; re-enabling is near-free. Destroy +
  recreate re-pays the full createComponent cost. For pop-ups, menus, tooltips, and
  scroll cells: pool a fixed set and toggle `enabled`.

- **`LC2` `[MED]`** — Virtualize long scrollable lists. Instantiate only visible rows plus
  a small buffer; recycle on scroll.

- **`LC3` `[MED]`** — Spread batch creation across frames. Creating N components in one
  frame runs all their initializers **and** `onAwake` synchronously in that frame (they
  don't stagger themselves), and their `OnStartEvent` + first update then all land in the
  *next* frame — so a big batch is a **two-frame spike** (frame N: awake work; N+1:
  start/update work). Create a handful per frame to flatten both.

- **`LC4` `[HIGH]`** — Lazy-`require()` editor-only or feature-gated heavy modules. A static
  top-level `import` is evaluated at Lens start even if the device path never reaches it — so
  editor-only data (mocks, fixtures) and rarely-opened features (emoji tables, ASR, dropdowns)
  pay their full evaluation cost on **every launch**. Move the dependency to an in-function
  `require()` (or `import type` + a lazy `require`) so it evaluates only on first use.
  (Relates to `CC10`.)

- **`LC5` `[MED]`** — Defer feature-UI construction to first use. Don't instantiate prefabs/panels
  at boot for features the user may never open (keyboards, dropdowns, emoji panels, dialogs). Build
  on first show and reuse after; a one-line `if (this._built) return` guard keeps the second open
  cheap. Moves the build off the launch critical path (`CC8`/`PF1`).

- **`LC6` `[MED]`** — Resolve many named children in **one** tree traversal. Looking up N named
  descendants with N separate name searches re-walks the whole subtree N times (O(N × tree)) —
  a real startup cost on joint/bone/slot rigs. Do a single traversal that collects all needed
  objects into a name→object map.

- **`LC7` `[HIGH]`** — Async handlers must not inherit the interaction frame. A handler fired
  by an external source (network response, timer, asset/decode completion) lands on whatever
  frame it happens to fire — including mid-scroll or mid-gesture. If it does more than O(1)
  bookkeeping (state rebuild, re-filter, list reposition), defer while interaction is active:
  coalesce to a latest-wins snapshot, apply on quiescence (a short quiet window), and bound
  staleness with a hard cap so continuous interaction can't starve updates. Latest-wins
  requires full-snapshot states; deltas need merge logic. (In practice, moving paginated
  list updates off scroll frames can turn a single-digit-fps stutter back into a smooth scroll.)

- **`LC8` `[HIGH]`** — Admission-control heavy native jobs. A cheap-looking script call can
  enqueue expensive work on shared engine threads — texture decode/upload, remote asset loads,
  prefab instantiation, mesh builds — that **never appears in a script profile**. The
  attribution tell: frame ms ≫ measured script ms ⇒ the frame is native-bound; attribute before
  optimizing script code. Own the admission: a small fixed concurrency cap with a priority
  queue, hold new starts while interaction is active and drain on settle, stagger below-the-fold
  loads. A cache layer above an uncapped loader is **not** admission control.

- **`LC9` `[MED]`** **(framework)** — Opting out of framework-managed behavior transfers the
  *whole* invariant to you. A skip/disable flag (manual collider management, manual layout,
  manual visibility) hands over everything the framework path maintained — including for content
  added later, which silently gets no management. Before setting one: enumerate what the
  framework covered, confirm your replacement covers each item, and document the ownership
  transfer at the opt-out site.

- **`LC10` `[HIGH]`** — Every subscription to a longer-lived emitter needs an unsubscribe on
  destroy. A handler added to a singleton/global/service event retains the subscriber **for the
  emitter's lifetime**: the closure pins your instance, and your instance pins everything it
  references — a leak that grows with every create and survives destroy. Store the unsubscribe
  function (or the handler, for `remove`) at subscribe time and call it in your destroy path.
  Watch the stealth case: a utility object you construct per instance (logger, helper) whose
  **constructor** subscribes on your behalf — the subscription exists even though your class
  never wrote `.add(...)`.

- **`LC11` `[MED]`** — Phase-guard handlers on propagating interaction events. Event systems
  that trickle/bubble through the hierarchy (e.g. Interaction Kit interactables)
  deliver the *same* event to every ancestor in **both** the trickle-down and bubble-up phases —
  an unguarded handler runs twice per descendant event at every ancestor level, on top of once
  at Target on the target itself. Unless you are deliberately implementing ancestor behavior,
  start the handler with `if (event.propagationPhase !== "Target") return` — and put the guard
  **before** any side effect, not after the first one.

---

## NB — don't bother (avoid wasted effort and worse code)

- **`NB1`** — Don't rewrite `this.getX()` to `this.x` for perf. They measure equivalent
  on device — both reach the same natively-cached reference. Use whichever reads cleaner.
- **`NB2`** — Don't micro-tune `++i` vs `i++`, `obj['k']` vs `obj.k` (**constant** key —
  equivalent; but a *variable* `obj[key]` is **not** equivalent to static access, see `SH6`),
  `let` vs `const`, short variable names, or `if/else` vs `switch`. Zero runtime difference.
- **`NB3`** — Modern syntax is fine: optional chaining, nullish coalescing, destructuring,
  default params, rest params, template literals. Use freely.
- **`NB4`** — `new Event()` is cheap (one small allocation, one own-property) — don't avoid
  it for perf. The cost of an event-heavy class is the **number** of eager event/accessor
  own-properties per instance (see `CC5` / `SH1`), not constructing any single Event.
- **`NB5`** — Don't try to beat the fixed per-instance createComponent cost, the per-`@input`
  binding cost, or the prototype setup the compiled component does — those are engine-level.
  Reduce instance and input *counts* instead (`CC1`, `CC11`, `CC13`).
- **`NB6`** — Don't pre-optimize cold-path code. Measure first, then optimize the top
  cost. Most patterns sit on the flat part of the curve.
- **`NB7`** — Don't engineer around identical-value transform writes for fear of dirty-cascades.
  The engine's transform setters equality-check natively and skip dirtying when the incoming
  value equals the current one. JS-side last-value gating is still worth it on per-frame paths —
  but only to save the native crossing, not to prevent subtree invalidation.
- **`NB8`** — Don't switch TypeScript `private` fields to native `#private` for perf. TS
  `private` compiles to a plain own field. Native `#` fields still count toward the `SH1`
  64-property cliff, read slightly slower, and make construction noticeably slower on deep
  inheritance chains. Backing a getter with a `#` field doesn't make the getter cheaper
  either (`SH7`).

---

## Pre-merge checklist for a new component

- [ ] How many own-properties will instances have? (`@input`s + fields + engine props, **summed across the whole inheritance chain** — stay under 50.) — `SH1`
- [ ] How many `@input`s, and can related ones be grouped? — `CC1`
- [ ] Any non-literal `@input` initializers? (They silently don't run.) — `CC2`
- [ ] Any plain (non-`@input`) field initialized with `new vec3()`/`new quat()` on a high-instance component? (Create it lazily; don't make it an `@input`.) — `CC3`
- [ ] Any optional reference-type `@input` without `@allowUndefined` or `?`? — `CC4`
- [ ] Any eager `publicApi()`-style accessor field initializers? (Make them lazy getters.) — `CC5`
- [ ] Any `.bind()` or `createEvent` outside the point of registration? — `CC6`, `CC7`
- [ ] Is `onAwake` (or `OnStartEvent`, which is still in the first frame) doing real work that could be deferred to a later frame? — `CC8`
- [ ] Any getter/setter or deep inherited method called on a per-frame path? (Read the field or cache to a local.) — `SH7`
- [ ] Does it register `UpdateEvent` when it only needs to act on change? — `PF2`
- [ ] Any value-type getter (`getWorldPosition` etc.) or allocation inside a per-frame body? — `PF3`, `PF4`
- [ ] Any `getInvertedWorldTransform()` on a hot path without your own cache? — `PF3`
- [ ] Any large/float numbers written to fields or array elements per frame? (Boxed on Specs.) — `PF6`
- [ ] Will it be instantiated frequently (lists, grids)? If so, re-scrutinize every answer above. — `PF1`, `CC11`
- [ ] Will it be subclassed or flow through shared framework methods? Watch shape divergence. — `SH4`, `SH5`
- [ ] Any known-shape object read by a *variable* key (`obj[key]`), or a generic by-key helper/loop over a fixed field set? (Use static access; reserve computed keys for `Map`-like dynamic sets.) — `SH6`
- [ ] Any lazily-filled container using optional `field?` keys or an accreting `{}`? (Declare all keys, init `null`, type `T | null`.) — `SH4`
- [ ] Any `delete` on instances, or `delete`/`defineProperty`-redefine on a *shared prototype*? (Class-wide slow-down.) — `SH2`
- [ ] Is "off right now" handled by `enabled = false` rather than destroy? — `LC1`
- [ ] Is any helper a `@component` that needs no scene attachment/lifecycle? (Make it a plain owned class.) — `CC13`
- [ ] Any constant table/map/config rebuilt per instance instead of hoisted to module scope? — `CC14`
- [ ] Any `instanceof <ConcreteClass>` for a type check? (Use a discriminant field + `import type`.) — `CC15`
- [ ] Any static `import` of editor-only or rarely-used heavy modules? (Lazy-`require`.) — `LC4`
- [ ] Any verbose/debug logging on a hot or per-event path not gated by a `DEBUG` constant? — `JS8`
- [ ] If pooling/scratching a return value: does any caller retain it past the call? (Keep the return fresh; pool intermediates.) — `PF7`
- [ ] Any reused scratch on a path that can re-enter synchronously (handler re-dispatch)? — `PF8`
- [ ] Any `getInstance()`/large literal/`requireAsset` at module top-level? (Defer to first use.) — `CC16`
- [ ] Any startup path doing N separate name searches for N children? (One traversal.) — `LC6`
- [ ] Any async/external-event handler (network, timer, load callback) doing non-trivial work that could land on an interaction frame? (Defer to quiescence: latest-wins + quiet window + cap.) — `LC7`
- [ ] Any uncapped burst of native jobs (decodes, loads, instantiations)? (Concurrency cap + interaction-aware drain.) — `LC8`
- [ ] Any per-frame/per-event scene-graph search, or a full per-frame pass over items when only some changed? — `PF9`
- [ ] If removing repeated writes/effects: is the repetition load-bearing (config propagation, self-healing, late-created targets)? — `PF10`
- [ ] Any framework opt-out flag set without enumerating the invariant it hands over? — `LC9`
- [ ] Any hot-path vector-math chains (`.add().sub().normalize()`…)? (Flatten to scalar locals or a scratch.) — `PF11`
- [ ] Any hot-path event emission that builds payloads/walks ancestors before checking for subscribers? — `PF12`
- [ ] Every subscription to a singleton/service event paired with an unsubscribe on destroy (including subscriptions made inside helper constructors)? — `LC10`
- [ ] Handlers on propagating interaction events phase-guarded to Target **before** any side effect? — `LC11`
- [ ] Identical-styled instances each re-pushing a full uniform payload instead of cloning a pre-styled donor material? — `CC17`
