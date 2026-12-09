---
name: specs-sync-kit
description: "Build and verify shared or colocated SPECS experiences with SyncKit: ownership, synced state, and multiplayer testing."
user-invocable: false
---
<!--
Copyright 2026 Specs Inc.
SPDX-License-Identifier: Apache-2.0
-->

# SyncKit — Multiplayer Guide

Use this skill for multiplayer design, recipe selection, and version-independent
SyncKit footguns. Do not use it as an API reference: the installed SyncKit
README and source own imports, class members, signatures, Inspector fields, and
limits. Visuals (UI, icons, meshes, sound) come from sibling skills (§9).

## §0 — Build method

1. **Find the recipe before you design.** Match the concept to a §5 row. When
   one fits, start from it; reinventing an existing recipe is the most common
   source of avoidable bugs.
2. **Build and verify one layer at a time.** SyncKit failures are silent at
   author time (a claim that "succeeds" but doesn't stick, a gate that quietly
   disables an object). Confirm each layer with the §11 loop (two joined Previews,
   Connected Lens Monitor, per-pane checks) before stacking the next.
3. **Inspect the live object before changing code.** For "I don't see it / can't
   interact / it desyncs," query the runtime object's transform, scale,
   ownership, and actual synced values first.
4. **Check the §10 Preview decoder before fixing flaky behavior.** Host
   election, user lists, session stickiness, and server time behave differently
   in the two-pane mock than on hardware. Do not write code to fix the simulator.

## §1 — Load the installed package contract

Invoke [ensure-package-installed](../ensure-package-installed/SKILL.md) for
`SyncKit` and follow its **Package documentation handoff**. Load the installed
start-menu and colocation guidance before scene placement. Missing or
insufficient docs go through that handoff's gap procedure.

## §2 — Load-bearing setup rules (re-confirm before you build)

Apply these right after the prefab is in the scene; they are not user TODOs.
`ls-clad:specs-sync-kit-validator` checks the scene-side rules after the build
(examples disabled, start mode, device tracking, ready-gated content, entity
scripts); confirm the platform target and the remaining rules yourself.

1. **Target Specs.** Follow the README's platform steps, and confirm the
   project `.esproj` has `targetPlatform: Spectacles`; a project scaffolded from a Snapchat
   template still builds for Snapchat while SyncKit previews fine.
2. **Camera has Device Tracking in World mode** (README setup step). Without it,
   colocation fails at runtime.
3. **Ship with the start-menu start mode.** The installed start-menu README owns
   the modes. Use the menu-less multiplayer mode only as a temporary debug knob
   and revert before any handoff, screenshot, or recording (§10 `startMode`).
   For single-pane testing, use the start menu's mocked-online single-player
   type so sync code paths run.
4. **Disable bundled example content.** When the installed prefab carries an
   `Examples` subtree under `EnableOnReady`, disable it; it is hidden at edit
   time and renders sample objects over your scene at session-ready. If Preview
   reloads then exceed the inspection tools' readiness timeout, delete the subtree
   instead; nothing references it.
5. **Put all synced content under `Colocated World / EnableOnReady`** (§3).
6. **Spawn Location-synced prefabs inside the colocated subtree.** An
   Instantiator whose spawns carry Location-mode transform sync must parent
   spawns under the colocated world (spawn-as-children plus a wired spawn
   parent); the default spawns at scene root and throws at instantiate. Read the
   installed Instantiator inputs for the exact fields.
7. **Wait for TypeScript compilation before dragging the prefab** into the scene;
   instantiating early can corrupt its script links.
8. **For local multi-user testing, use visible Preview panels.** Open them with
   `PreviewPanelTool` `openPreview` because hidden previews do not join the
   session, then pass each participant panel's exact title as `previewName` to
   every preview tool call for that participant.

## §3 — Scene placement

All synced content goes under the SyncKit prefab's
`Colocated World / EnableOnReady`.

- `Colocated World` is the shared coordinate frame: transforms beneath it mean
  the same physical place for every user.
- `EnableOnReady` starts disabled and is enabled at session-ready (and by the
  start menu in single-player), hiding half-initialized content during mapping.
- Custom objects placed elsewhere inside the SyncKit prefab are deleted when the
  prefab is reverted during a package update.
- **Hierarchy decides when UI renders, not its transform behavior.** Head-locked
  or billboarded HUDs still go under `EnableOnReady`; at scene root they render
  at launch on top of the start menu. Place UI at scene root only when it must
  show before session-ready (a custom lobby replacing the start menu, which you
  then disable).
- `[CONFIGURE_ME]` in object names is a hint to humans, not a runtime gate.
  Never flag the name itself; flag misconfigured properties.
- For content the first user should face at start (shared HUD, intro panel), use
  the package's position-initializer helper with transform sync on the shared
  root, triggered only for the mapper.
- Location-pinned multiplayer: the installed SyncKit docs (colocation topic) and
  `/specs-custom-locations`.

## §4 — Readiness

SyncKit has separate readiness gates for the session, each sync entity, and each
instantiator. **Wait on the gate of the object you are about to call;** chain
them when a call needs more than one (session → instantiator → instantiate).
Subscribing to events and declaring storage properties is safe before ready;
reading synced values, writing, sending events, and instantiating are not. A
joiner's server value may still be unset inside the ready callback; read the
current-or-pending value there. The installed `Core/` source names each gate.

**A session can end and come back.** Current SyncKit leaves the session on an
explicit leave and whenever the OS suspends the Lens on device, then rejoins as
a new connection. A ready callback does not run again on a return to the same
session; the installed docs' leave-and-rejoin topic owns the events and what a
leave clears. Do per-session work (re-spawn your own content, reset local game
state) per session, not once (§6.4).

**Mode asymmetry.** In the start-menu mode a pane's `EnableOnReady` scripts wake
only when that user taps Multiplayer, so panes boot seconds apart and a late
pane misses connection and host events that already fired. Pair every "I am
authoritative now" event subscription with a per-frame retry in `UpdateEvent`
(§10).

## §5 — Pattern index

This skill carries no SyncKit code. For each pattern below, the design notes are
in the section shown; the working code comes from the installed SyncKit package:
its docs first, then its shipped examples (run the installer's handoff with
`source: true`, `match: "Examples/"`, and read the example that matches). Write the
experience's script from those and type-check it against the installed package;
never from memory.

| Need | Design notes |
|---|---|
| Sync one object's transform (manual, selective/conditional axes) | §6.1 |
| Per-player floating name tag | §6.2 |
| Host-only spawn of the shared world | §6.3 |
| Per-player spawn (each device spawns its own) | §6.4 |
| Two-team scoreboard (owner-arbitrated) | §6.5 |
| Claim-and-destroy pickup | §6.6 |
| One-shot networked signals / cross-script bus | §6.7 |
| Targeted ping with acknowledgement | §6.7 |
| Per-player avatar following the head | §7 |
| Short-lived per-event object (laser dot, ping marker) | §7 |
| On-demand objects that outlive their spawner | §7 |
| Multi-state player label (status, availability) | §7 |
| Turn-taking grid game (controller only; you render the marks) | §7 |
| Unowned shared UI controls (sliders, text input) | §7 |
| Per-connection broadcast (hand poses, cursors) | §7 |
| Drift-free shared countdown | §7 |
| Grabbable piece with cooperative ownership transfer | §7 |
| Draggable piece that locks into one of N slots | §7 |
| Deterministic per-player color | §7 |
| Synced material color | §7 |
| Specs user lookup (name, Bitmoji) | §7 + the installed SyncKit docs |
| Keep a player's own data (score, inventory) through a leave and rejoin | §7 |
| Verify a build: Previews + Connected Lens Monitor, gates G1–G6 | §11 |
| Structural check after the build | spawn `ls-clad:specs-sync-kit-validator` |

## §6 — Core recipes (design notes)

### §6.1 — Transform sync

Default to the package's declarative transform-sync component on the object:
position and rotation in Location (colocated-frame) space, scale off, smoothing
on. Its settings are fixed at runtime. Use transform storage properties only for selective axes, conditional sync, runtime-tuned smoothing,
or a transform that must share an entity with other game state. For grabbable
objects follow the grabbable-piece notes in §7.

### §6.2 — Name tag

One spawner under `EnableOnReady` with an Instantiator configured per §2 rule 6;
each device spawns its own tag. **Bake one-shot data into the spawn's custom
data store, don't sync it:** the controller reads the name from the network
root's data store and derives team color from the owner's connection id. Auto
properties on a shared, unowned entity broadcast from every device and
last-write-wins thrashes (§10). Resolve the display name through a fallback chain;
Preview panes can return an empty display name.

### §6.3 — Host-only spawn

Use when exactly one device seeds shared state (coins, level layout, turn
arbiter). Seed **once per session** from the spawner's own claim-on-create
entity, with a "seeded" flag in its store: its owner is unique and is
re-claimed when it leaves, and the flag stops a new owner re-spawning
collected items. Don't gate seeding on the host at ready — the host can still be
unknown then. Spawn shared items unowned so any device's destroy deletes them
for everyone, and give each spawner its own id prefix. If spawned prefabs must be grabbable, the **prefab asset itself**
carries every interaction component plus the piece controller and transform
sync; the Instantiator replicates only the prefab's components, so scripts on a
separately built sibling never reach peers. Distinguish variants with a role in
the custom data store, read in the prefab's ready callback.

### §6.4 — Per-player spawn

Every device instantiates its own object **once per session**, claiming
ownership with owner-scoped persistence: on the first join, after a return
(a leave deletes owner-scoped content), and in another session. Reset the
spawned flag on the session-left event and spawn again once the Instantiator
reports ready — ready callbacks don't re-run on a return. Claiming at spawn owns
only the prefab's **root** store; leaf entities inside it (including the
transform-sync component's, which starts unowned) are not owned by the spawner.
Split player-vs-observer logic on the network root's locally-created flag; when
the object needs a live, transferable owner, give its controller its own
claim-on-create entity.

### §6.5 — Scoreboard

One owned entity holds the scores. The owner writes directly; non-owners route
deltas to the owner through an event; every device repaints from the property
change callback, including the writer.

### §6.6 — Collectible

Serialize destruction through a competitive ownership claim: only the first
claim succeeds, so destroy runs once. Send the score update first, then delay the
destroy briefly so that update lands before the entity disappears. A collectible needs no transform sync: the spawn pose is applied on every
device and it never moves. Put the script on the prefab's top object and spawn
it unowned so its destroy deletes the item for everyone.

### §6.7 — Networked events

**Decide state vs signal first (§8).** Durable "the world looks like X now"
belongs in a storage property; events are for one-shot signals (SFX, bursts,
gesture reactions, damage routing). An event sent on a timer or in a loop is
the smell.

- **Events are scoped to one entity.** A send on entity A reaches only listeners
  on entity A, on every pane. It is not a global bus. To signal between scripts,
  share one entity (an event bus) or send on the entity the receiver
  listens to.
- **Targeting:** broadcast (includes self), remote-only, or include a target
  connection id in the payload and filter on receive. For acknowledged requests
  use a dual-event handshake (request + acknowledgement).
- **Self-delivery is synchronous and re-entrant.** Re-sending the same event from
  its own handler recurses into a stack overflow. In a presence/announce
  handshake, add your own id to the dedup set before the first broadcast and
  return early on known ids, or re-announce remote-only.
- Late joiners never receive past events (§10).

## §7 — Composite recipes

- **Pick spawn persistence by lifetime, not trigger.** Owner-scoped = disappears
  when its owner leaves (avatars, transients, tags); session-scoped = stays until
  destroyed or the session ends (dispensed pieces, dropped pickups).
- **Turn-taking:** serialize the grid in one string
  property, assign roles through a presence handshake, and keep per-symbol
  scores. Render every cell from the grid, or the board looks empty while sync
  works. Keep one score source, never two.
- **Unowned shared state** (sliders, per-user slices): use a raw realtime store with first-vs-joiner seeding
  and echo guards; late joiners read existing slices once on join.
- **Countdowns:** store the end time on one owned entity; the owner broadcasts
  remaining time at a throttled rate and non-owners display that value
  (§10 server-time).
- **Turn rotation with late joiners:** append new connection ids on join; never
  freeze the list at startup and never re-sort mid-game.
- **Per-player data that survives a rejoin** (score, stats, inventory): key it on
  the account `userId`, not the connection id — a returning device has a new
  connection id but the same `userId`. One claim-on-create, session-scoped entity
  holds the map; devices send "add to mine" events and the owner applies them to
  the sender's user id taken from the message, never the payload. Keying on the
  connection id works only if the game records the old id before the leave and
  moves the data on return (a reclaim event the owner validates).
- **Grabbable pieces:** gate ownership in the manipulation start/end handlers
  and leave translation enabled; per-turn
  gating toggles `Interactable.enabled` each frame (§10). A snap-to-slot piece
  adds a slot-index property as the authoritative final position and owner-only
  hover previews.

## §8 — Decision tables

**SyncEntity storage properties vs raw realtime store**

| Use case | Storage property on an entity | Raw realtime store |
|---|---|---|
| Owned authoritative state (scores, turn order, grid) | yes | clunky |
| Free-for-all unowned state (shared sliders) | clunky | yes |
| Per-user slices keyed by connection id | clunky | yes |
| Ownership semantics (turns, pickups) | yes | no |

**Transform sync mechanism**

| Use case | Transform-sync component | Transform storage properties | Manual vector properties |
|---|---|---|---|
| One device drives, others follow | **default** | no | no |
| Grabbable with ownership transfer | yes + ownership gating (§7) | no | no |
| Selective axes or conditional sync | no | yes | yes |
| Many host-simulated entities, position only | no | no | one throttled snapshot (§10 data shape) |

**Storage property vs event**

| Use case | Storage property | Event |
|---|---|---|
| Continuous state (positions, scores, toggles) | yes | wrong tool |
| Late joiner must see current condition | yes | never replayed |
| One-shot signal | clunky | yes |
| Targeted message | clunky | yes + target filter |
| Payload beyond a small message | yes | dropped silently |

**Authority gate**

| Scenario | Gate |
|---|---|
| Per-entity writes (~90% of game state) | that entity's own-store check on a claim-on-create entity |
| Session-wide action, or no claimed entity yet | `isHost() === true` (it returns `null` before election) |
| Cooperative handoff | request ownership |
| Competitive grab (first wins) | try-claim ownership |
| Local UX cues for a dragged piece | the dragged entity's own-store check |
| "Did I spawn this?" | the network root's locally-created flag |

**Gate an interactive object on its own ownership.** Host-only content uses the
host gate; an object each player controls gates its interactivity on its own spawn (the
network root's locally-created flag) or on its controller's own claim-on-create
entity (§6.4). Never
gate object A's interactivity on object B's ownership or on a mirrored
"owner id" property.

## §9 — Cross-references

| Need | Skill |
|---|---|
| Buttons, text, frames, sliders, layout | `ls-clad:specs-build-ui` |
| Icons | `ls-clad:icon-selector` |
| Procedural meshes | `ls-clad:build-mesh` |
| Sound effects | `ls-clad:build-sfx` |
| Hand-gesture interactions | `ls-clad:specs-interaction-recipes` |
| TypeScript, `@input`, lifecycle events | `ls-clad:lens-api` |
| Updating bundled package versions | `ls-clad:update-lens-packages` |
| Custom Location pinning | `ls-clad:specs-custom-locations` |
| Simulating the start-menu tap in Preview | `ls-clad:specs-preview-interaction` |
| Runtime preview tools and fallbacks | `ls-clad:lens-studio-field-notes` |

Connected Lens product concepts and testing workflow (multiple Preview panels,
Session ID, Connected Lens Monitor, on-device testing):
`references/docs/connected-lenses-overview.mdx`,
`references/docs/using-connected-lenses.mdx`,
`references/docs/building-connected-lenses.mdx`.

## §10 — Common pitfalls

**Preview decoder** (two-pane mock ≠ hardware; reset both panes between runs):

| Symptom in two-pane Preview | Cause and fix |
|---|---|
| Wrong host, or both panes host | Menu-less mode re-joins a sticky session when one pane refreshes. Test in start-menu mode and reset both panes together. |
| State or ownership leaks across runs | Sticky session. Reset both panes, or randomize the Session ID. |
| Countdown drifts between panes | Server time is per-pane in the mock. Owner broadcasts the value. |
| "Host requires authentication" warning | Expected fallback to the mocked session. Ignore it. |

**Ownership and writes**

- A non-owner write is silently dropped. Check ownership first or route the write
  to the owner through an event.
- Two entities on one SceneObject (a script entity plus a sibling transform-sync
  component) have separate ids and stores, but the package's "entity on this
  SceneObject" lookup returns the first one. Look the right one up by component,
  or put separate concerns on separate SceneObjects.
- Auto properties (including text binding) need an entity with one clear owner;
  on an unowned shared entity every device broadcasts and clobbers the others.
- A spawn instantiated without claiming ownership leaves the network root
  unowned; a later leaf claim reports success but never sticks. Claim at spawn.
- Gate on the own-store check alone; ANDing it with a mirrored property makes the
  gate fail when that property replicates late.
- Local UX cues driven by a dragged shared piece (halos, snap previews) run on
  every device; gate them to the owner or remote mirrors light spurious cues.
- At snap commit, transform sync can deliver a stale mid-drag pose after the
  ownership release. Derive the final pose from a discrete slot-index property on
  every device.
- Reset-to-default state changes: every entity's owner destroys its own entity
  from the shared property's change callback. Do not fan out local events.
- Shared singleton manager entities need a custom, fixed network id so every
  client resolves the same entity; the default id differs per client.

**State, events, and data shape**

- Late joiners receive current property values but no past events. Keep anything
  a joiner must see in properties.
- Event payloads have a small size cap and oversized ones are dropped without an
  error. Put broadcast-like data in a string property, encode compactly, and
  throttle chatty properties to stay under the session rate limit. To diagnose a
  dropped event, search logs for `Scn.Multiplayer.Session`, then for
  `'String match data received: %s'` with `discarded due to overly large
  arguments size` (`limit: 1024`).
- Declaring a storage property does not sync it; add it to the entity (or pass a
  property set at construction).
- Local script state (spawned SceneObjects, handle arrays, timers) is per-device.
  Pick sync by data shape: a slot-index list for placements from a known table →
  one throttled snapshot string for host-simulated positions → Instantiator plus
  transform sync only when you need rotation, ownership transfer, or per-entity
  properties.
- **Physics run by one device.** Shared physics needs one authority — the owner
  of the game-state entity (claim on create), not the host:
  1. Only the authority runs live physics; on every other device the bodies are
     non-dynamic and follow its snapshot.
  2. The authority publishes a compact, throttled snapshot of the moving bodies
     (~10 Hz, the data-shape rung above) plus a phase value ("falling" /
     "settled").
  3. The authority decides "settled": every body's speed below a small threshold
     for several consecutive frames, then writes the phase.
  4. If the authority leaves mid-fall, a survivor re-claims the entity and, on its
     owner-updated event, switches its bodies to dynamic from the last snapshot
     and resumes publishing.
- There is no private per-user state; every synced value is visible to every
  client. Keep hidden information local and sync only revealed outcomes.
- Realtime store keys are last-write-wins. For append-only data use one entity
  per item, or one owner-held JSON array with appends routed to the owner.
- Cross-session persistence is not supported on Specs; use session- or
  owner-scoped persistence.
- Team assignment by user-count parity breaks under churn. Use a host-owned team
  registry filled on join.

**Lifecycle and boot order**

- Gate instantiation on the Instantiator's ready check: calling it with no session
  (before the first join, or between a leave and the rejoin) throws and leaves an
  empty holder object.
- An unwired prefab `@input` passed to instantiate crashes the Instantiator.
  Wire the prefab, or keep the script input beside an Instantiator that lists
  the same prefab.
- Sibling lookups and cross-singleton `.instance` reads inside `onAwake` or a
  ready chain can run before peers wake (owned entities can be ready
  synchronously on the host). Start the ready chain from `OnStartEvent`.
- The user-joined event never fires for the local user. Seed player tracking
  from the connected event, then add remote arrivals; `getUsers()` gives the
  live count.
- Late joiners miss one-shot announces. Re-broadcast your announce when a new
  peer announces, guarded per §6.7.
- Players and the host can leave mid-session. Use owner-scoped persistence for
  per-player content and remove a departed player's slices on the user-left
  event. Shared state on a claim-on-create entity is re-claimed by a survivor
  automatically; for an entity without a pending claim, re-claim from its owner
  updated event. Re-check host-only logic on host updates, not only
  at init, and verify ownership reassignment on device.
- Non-owners still need a per-frame UI tick for countdowns: split the update into
  an all-clients display section and an owner-only state-transition section.
- `EnableOnReady` wakes at different times per mode and per pane (§4). Combine
  event subscriptions with a per-frame retry for authoritative transitions.

**Leave, rejoin and suspension**

- A suspended device leaves and comes back as a new connection: seats and roles
  keyed on the connection id are freed; let the returning player take a seat
  again.
- Never use owner-scoped persistence on an entity authored into the scene: the
  owner's leave (including a suspension) destroys that object for everyone and
  nothing recreates it.
- Reset per-session state (player lists, buffered events, cached spawned
  objects) on the session-left event, and don't send events while out of a
  session — they queue into the next one.
- A suspension can't be simulated in Preview; test leave and rejoin with §11 G5.
  In Preview, choosing Multiplayer after a leave rejoins the same session
  directly; on device the package's session selector may appear first.

**`startMode`**

- Keep the start-menu mode persisted; it is the path users run. Verify by
  simulating the Multiplayer tap (`ls-clad:specs-preview-interaction`). A
  temporary menu-less flip through `scene-graphql` lives in editor memory until
  saved and snaps back to the prefab default on package reinstall or reimport.
  Flip back immediately; never hand off in menu-less mode.

**Interaction on synced prefabs**

- IK raycasts target collider components; a physics body counts (it is a
  collider), but a physics-object preset's body is dynamic and falls under
  gravity — turn dynamic off or use a plain collider.
- Set the collider shape to match the visual mesh; a default sphere on a box
  misses pinches at the corners.
- Never disable translation to gate grabbing; it blocks the manipulation state
  machine so cooperative grab never starts. Gate with `Interactable.enabled`
  each frame and claim or release ownership in the manipulation handlers.
- Cache a target's position before calling a method that may destroy it; stale
  handles crash on the next transform read. Prune dead handles immediately.


## §11 — Verify in Lens Studio: multiple Previews + Connected Lens Monitor

Every multiplayer layer gets verified with ≥2 Previews in one session. Proof comes from two independent sources:
- **the Connected Lens Monitor** — the session's truth: users, host, every store's owner and values;
- **per-Preview runtime queries** — what each device actually rendered.

Neither alone is enough: the monitor proves the session's state, not that each Preview applied it. **Never accept the acting pane's own logs as proof** — its local `onAnyChange` fires even when nothing reaches the session (§11.5).

### §11.1 Tools

| Tool | Use |
|---|---|
| `PreviewPanelTool` | `listPreviews` (index + native title), `openPreview` (opens ONE pane per call, returns its index + title; up to 7 extra), `getConfig` / `setConfig` (per pane — a new pane may not inherit the first pane's simulation settings, so compare), `refreshPreviews` (refresh panes together), `closePreview` (non-primary only) |
| `QueryRuntimeSceneTool`, `CaptureRuntimeViewTool`, `PreviewInteractTool`, `InjectPreviewGesture` | per-Preview inspection and input — always pass `previewName` = the exact native title from `listPreviews` (e.g. `"Preview 2"`) |
| `ConnectedLensMonitorTool` | `start` → `wait` (conditions: `userCount ≥ n`, `hostPresent`, `storePresent`, `storeOwner`, `storeValue`) → `snapshot` → `stop` |
| `actions/open-connected-lens-monitor.ts` (ExecuteEditorCode `path`) | opens the **Connected Lens Monitor panel** (Window → Utilities) so the user can watch along; `args: {open: false}` closes it. The data doesn't need the panel. |
| `actions/connected-lens-monitor-snapshot.ts` (ExecuteEditorCode `path`) | **fallback** when `ConnectedLensMonitorTool` returns `api_unavailable`: `args: {action: "start" \| "snapshot" \| "stop", includeMessages?, messageLimit?, maxStringChars?, entityId?, keyPrefix?, storeLimit? (default 50)}`; `start` returns at once, so poll with `snapshot` — reads the same `LensStudio:ConnectedLensMonitor` API; its `userCount` already excludes the monitor's own connection (listed in `monitorConnections`) |
| `RunAndCollectLogsTool` (`mode: "tail"`) | Preview logs; print lines are framed `[Preview N]` |

Pass the actions by absolute `path` (this skill's directory + `actions/<file>.ts`); don't paste them as inline code.

**Monitor facts that matter:**
- **The monitor is itself a connection.** Lens Studio's monitor joins the session with display name `STUDIO_CONNECTED_LENS_MONITOR`, and SyncKit filters it out of `getUsers()`. The monitor's own `users` list normally omits it too, but exclude that display name if it ever appears and never treat it as the host or owner you're looking for. If it is listed, `userCount` conditions count it: wait for `atLeast` N+1 and confirm with a snapshot.
- **Start it after the Previews have joined.** Started before any Preview has joined, `start` times out with `isMonitoring: false` (with no session ID at all it fails with `No Connected Lens session ID is configured`). Call `stop` to cancel the pending start, join the panes, then `start` again.
- **Users map to panes by `displayName`.** Each Preview joins with its panel title as its display name (`"Preview 1"`, `"Preview 2"`), so the monitor's `users` list tells you which `connectionId` is which pane — owners and message senders become "Preview N" directly.
- **The host is normally reported** (`hostConnectionId` = the user with `isHost: true`) and follows host migration. The monitor learns it only from its join snapshot and later host-update events, so it can be `""`; treat an empty host as informational and prove authority with store owners (`storeOwner`).
- **It leaves on its own** when the session has no named non-monitor users (log: `Connected Lenses Monitor leaving: no named non-monitor users`), when it is elected host (`leaving: elected as session host`, then it rejoins after 1 s), and when the last participant leaves. After a leave it shows no users or stores until `start` is called again. Search the Lens Studio log for `Connected Lenses Monitor` when a snapshot stays empty. The tool's `start` and the panel's **Start Monitoring** button are the same call.
- **It never joins Previews** to multiplayer.
- **Find your store by `_network_id`.** The monitor's `entityId` is not SyncKit's network id, but every SyncKit store carries a `_network_id` value holding it. Locate your store by that value, then reuse its exact `entityId` — and re-resolve it after any refresh, edit or leave, because a recreated store gets a new `entityId`.
- **Ignore SyncKit's internal stores:** `_network_id` `__session` (persistence `Persist`, `_colocated_build_status`) and `__session_scoped` (`_first_joiner_connection_id`, `_session_nonce` — SyncKit's check that a rejoin landed in the same session).
- **Store values are strings**, compared exactly in `storeValue` (no numeric coercion). Formats seen for SyncKit properties:
  | Property | Written | Monitor value |
  |---|---|---|
  | `manualBool` | `true` | `"1"` |
  | `manualInt` | `42` | `"42"` |
  | `manualFloat` / `manualDouble` | `1.5` | `"1.500000"` (6 decimals) |
  | `manualString` | any text | the text, unchanged |
  | `manualVec3` | `(1, 2.5, -3)` | `"vec3(1.000000, 2.500000, -3.000000)"` |
  | `manualQuat` | 90° about Y | `"quat(0.707107, {0.000000, 0.707107, 0.000000})"` (w first) |
  | `manualIntArray` | `[3, 1, 2]` | `"[3, 1, 2, ]"` (trailing separator) |

  For any other type, read one snapshot first and copy its exact format. Prefer `storeValue` waits on ints and strings; for floats and vectors, snapshot and compare numerically yourself.
- **Users and owners are `connectionId`s.** An empty `ownerConnectionId` means unowned.
- **Messages are opt-in** (`include: ["messages"]`) and only cover what was sent after the monitor joined. Each `text` is JSON like `{"_message":"hello","_data":{…},"_network_id":"…"}` — match the event name and entity there. `messagesTruncated` means native history was lost.
- **`wait` can only count up** (`userCount` is `atLeast`). For a leave, poll `snapshot` until the user disappears (a few seconds).
- **Responses are capped** at about 24 KB, so filter with `entityId` / `keyPrefix` / `ownerConnectionId` and the limits. The tool's `keyPrefix` filters values only (every store is still listed and `_network_id` is dropped), so resolve the `entityId` from an unfiltered snapshot first.

### §11.2 Setup (once per verify session)

1. **startMode.** Leave the project's saved `startMode` at `START_MENU`. Don't change it for testing: join each Preview through the menu (§11.3 step 2), which is the path users take and works with `PreviewInteractTool`.
   - `MULTIPLAYER` also works (Previews auto-join on refresh) and should be tested once as its own pass if the Lens will ship with it, but it is a project change that can be left behind. If you ever flip it, restore `START_MENU` and save before handoff.
   - Re-run `ls-clad:specs-sync-kit-validator` before declaring done; it flags a project left on `MULTIPLAYER`.
2. **Previews.**
   1. `listPreviews`.
   2. `openPreview` until there are 2 panes (open the late joiner's pane later, in G3).
   3. **Warm up the Preview tools once** before the gates: the first `PreviewInteractTool` / `QueryRuntimeSceneTool` call can install its helper packages (and LEAF), which recompiles and reloads every Preview. Run one harmless query, wait for the recompile, then start.
   4. `getConfig` on index 0 and on each new index; `setConfig` any pane whose device / input type / source differs, so every pane simulates the same device on an **Interactive** room.
3. **Panel (optional, for the user).** Run `actions/open-connected-lens-monitor.ts`.
4. **Pane → connection mapping.** Read it from the monitor's `users` (`displayName` = pane title). Lens prints are framed `[Preview N]` by `RunAndCollectLogsTool`, so logs map the same way.

### §11.3 Join + session checks

1. **Refresh together.** `refreshPreviews` (no `indices`) gives every pane a fresh run. A refreshed pane rejoins as a **new connection** (new `connectionId`; its old ownerships are gone), so refreshing one pane mid-test invalidates every id you recorded — re-read the monitor after any refresh. **Any scene or script edit reloads every Preview and drops them out of the session**, so after each edit redo steps 1–3 (monitor `stop` → `refreshPreviews` → join every pane → `start`).
2. **Join every pane, and confirm each join.** In each pane (`previewName`), press the StartMenu's **Multiplayer** button with `PreviewInteractTool` by `uniqueId` from `QueryRuntimeSceneTool` (the menu slides into place after load, so a position read earlier goes stale; see `ls-clad:specs-preview-interaction`). Then confirm the pane joined — `RunAndCollectLogsTool tail` shows `[Preview N] … Connected to session`, or an `enabledOnly` query no longer finds `MultiplayerButton`; press again if neither shows within 10 s. A single un-joined pane is the #1 cause of "the other player never shows up". Press Multiplayer in every pane before starting the monitor. (Only a project already on `startMode = MULTIPLAYER` skips this step.)
3. **Start the monitor and wait for the session.** `ConnectedLensMonitorTool {action: "start"}`, then:
   ```json
   {"action": "wait", "conditions": [{"type": "userCount", "atLeast": 2}], "timeoutMs": 20000}
   ```
   Don't gate on `hostPresent`; the host is informational (§11.1).
   If the tool says `api_unavailable`, use the fallback action with `start`, then poll it with `snapshot`.
4. **Assert on the snapshot** (after excluding `STUDIO_CONNECTED_LENS_MONITOR` users):
   - **user count == pane count.** If it's more, a stale connection from an earlier run is still in the session: `refreshPreviews` all panes, rejoin, and re-check. If it's fewer, some pane hasn't joined.
   - **Host is informational.** If a user has `isHost: true`, it must equal `hostConnectionId`; but an empty host does not fail the check in Previews (§11.1).
   - **Every `claimOwnership: true` entity's store has a non-empty `ownerConnectionId`.** Shared entities you meant to leave unowned (SyncTransform, SyncMaterials) show `""`, which is expected.
   - **No duplicate stores** where you expect one shared entity (two stores carrying the same keys means each device created its own — see §11.5).
5. **Check each pane.** `QueryRuntimeSceneTool` per `previewName`: the synced objects exist and are enabled under `EnableOnReady`, and Text / transforms match. Then take a `CaptureRuntimeViewTool` per pane, and run `RunAndCollectLogsTool` `tail` for errors.

### §11.4 Behavior checks (per layer)

For every synced behavior: **act in one pane → wait on the monitor → confirm in the *other* pane.**

1. **Act like a player, and confirm the effect.** A tool's `success` means the gesture was sent, not that the Lens accepted it — confirm every action on the monitor (step 2) or in the pane. Keep drag endpoints away from UI buttons (a drag that ends on one presses it). Drive the interaction in Preview A with `PreviewInteractTool` the way a user would — from where the object spawns in that pane to the target, plus one off-target attempt — and check the acting pane's own visible state (turn text, status) too, not just the other pane's. A UIKit `Button` can report `obstructed` by its own generated `Collider` child when targeted by `uniqueId` / `name`; pinch at the button's `worldPosition` instead, read with `QueryRuntimeSceneTool` immediately before the pinch.
2. **Wait on the monitor** for the state the interaction should produce:
   ```json
   {"action": "wait", "conditions": [{"type": "storeValue", "entityId": "<from snapshot>", "key": "redScore", "equals": "1"}]}
   ```
   For handoffs, use `{"type": "storeOwner", "entityId": "…", "connectionId": "<A's connectionId>"}`, then `""` after release.
3. **Confirm in Preview B** with `QueryRuntimeSceneTool` that the visible result matches (score Text, piece position, spawned object present). The monitor proves the store changed; only B's query proves B applied it.
4. **Events.** Snapshot with `include: ["messages"]` and filter `messageConnectionId` to the sender. Each message's `connectionId` is the sender, and its `text` is `{"_message":<event>,"_data":<payload>,"_network_id":<entity>}` (a vec3 in the payload is encoded as `{"___lst":"vec3","a":[x,y,z]}`). A broadcast and a remote-only `sendEvent` look identical here, so the monitor proves the event left the sender, not who handled it: confirm the reaction in each receiving pane (query or log). When logging received payloads, print vectors with `.toString()` — `JSON.stringify` prints a revived `vec3` as `{}`.

**Required gates.** Run every gate on the final saved build and report each as `PASS` / `FAIL` / `N/A (reason)` / `NOT RUN (reason)` (§11.6). A build with any `FAIL` or `NOT RUN` gate is reported as "multiplayer partially verified", never "working".
- **G1 Join** — §11.3 steps 1–5.
- **G2 Behavior** — steps 1–4 above, for every synced layer.
- **G3 Late joiner** — after G2 has written state, `openPreview` a third pane, configure it (`getConfig` / `setConfig`), join it (§11.3 step 2), `wait userCount ≥ 3`. The new pane shows the **current** state (scores, placed pieces, seats) **and every object peers spawned before it joined** (name tags, avatars, seeded items) — query each by name there. Missing state was sent as an event; a missing spawned object means the spawner only spawns once instead of per session (§6.4).
- **G4 Leave** — `closePreview` a non-primary pane (an abrupt disconnect). Preview 1 can't be closed and is usually the host, so to test the host disconnecting, join Preview 2 first in a separate run (it becomes host), then close it. Poll `snapshot` until its connectionId is gone; its `"Owner"` objects disappear from the remaining panes; shared stores still have a writer where they should; host-only logic moved if the host left.
- **G5 Leave + rejoin** — run it **last**: adding a temporary Leave control is a scene edit, which reloads every Preview and drops all session state. Order: G1–G4 on the clean build → add the control → rejoin all panes and rebuild the state G5 needs → run G5 → remove the control → re-run G1 on the saved build (G5's table row says "edited after: temporary leave control only"). If the Lens has no Leave control, attach the package's `Examples/LeaveSessionExample` script (find the packed script asset by name, e.g. `assetsByName`) to a temporary SceneObject under `EnableOnReady`, add a UIKit `RectangleButton` script component as its child, and wire it to the example's leave-button input; press the button by `uniqueId`. Read the example's source through the installer's handoff with `source: true`. Its log lines (left, resumed, owner of its own claimed entity) are G5 evidence. In Preview, pressing Multiplayer after a leave returns straight to the same session (no session selector). Leave in pane B: B shows the StartMenu and nothing under `EnableOnReady` is enabled there; A shows B's `"Owner"` objects gone and every `"Session"` store intact. Press Multiplayer in B: the monitor lists B under a **new** connectionId; B shows the current state, its own per-player objects exist again, **B's own data (score, seat, turn position, inventory) is still B's**, and `claimOwnership: true` stores have an owner. Report suspension (`"suspended"`) as `NOT RUN (device-only)`.
- **G6 Ownership race** — first check both panes may act (whose turn it is, who may grab), then issue two `PreviewInteractTool` `Drag` calls on the same piece from two panes in one message (parallel tool calls, `durationMs` ≥ 1500). Then `wait storeOwner` for one of the two connectionIds, snapshot twice 1 s apart (owner stable), and check both panes show the same position. `N/A` only when a non-owner can't grab at all — name the gate.

### §11.5 Symptom → monitor evidence → fix

| Symptom | Monitor shows | Cause → fix |
|---|---|---|
| Other player's objects never appear | user count < pane count | a pane never pressed Multiplayer → join it (§11.3 step 2) |
| Owner's pane keeps changing a value, but the other panes freeze | the store value is frozen too | the owner's connection stalled silently (seen after a network blip; no SessionController error is logged) → `refreshPreviews` all panes, rejoin, re-check. Never verify from the acting pane's own log |
| Odd host / ownership after re-running | user count > pane count | stale connection from an earlier run → `refreshPreviews` all panes together, rejoin |
| A write "doesn't stick" on one device | that store's owner is another connection | non-owner `setPendingValue` isn't sent → route the write to the owner (§6.5) |
| Values flip back and forth / text reverts to default | store owner `""` and the value alternates between snapshots | unowned entity, several writers → give it an owner, or use one-shot `customDataStore` |
| Each device has its own copy of a "shared" manager | two stores with the same keys | network ids differ (runtime-created component) → `NetworkIdOptions(Custom, "…")` |
| Owned entity stays unowned | owner `""` on a `claimOwnership: true` store | owner left, or the claim failed → re-claim on `onUserLeftSession` / `onOwnerUpdated` (§10) |
| Piece stuck owned after release | owner = a connection that let go | async grant landed after release → release from `onOwnerUpdated` when owned but not held (for a working pattern, read the installed SyncKit examples through `read-package-docs.ts`, run with `ExecuteEditorCode`, with `source: true`) |
| Store correct, but one pane shows old state | store value is right | that pane's code doesn't apply remote changes → subscribe to `onAnyChange` (not only local events); query that pane |
| Event-driven effect missing on a late joiner | state store lacks the info | events aren't replayed → move it to a StorageProperty |
| A late joiner is missing objects that peers spawned earlier | their stores exist (one per spawned prefab) | older SyncKit build without the Instantiator catch-up → add the catch-up line (§10) |
| A player's own avatar / name tag is gone after a leave or suspension, for everyone | its `"Owner"` store is gone and no new one appears | the spawner spawns only once → spawn per session (§6.4) |
| Prefab spawns locally but not on peers | no new store for it, or a Lens log error `Could not find prefab with matching name` | prefab not in the Instantiator's Prefabs list, or Location sync outside `ColocatedWorld` |
| Store values never appear, monitor `start` fails | `No Connected Lens session ID is configured` | no Preview has joined yet → join first |

### §11.6 Handoff

0. **Verify the build you hand over.** If you edited the scene or any script after your last two-pane G1 + G2 pass, run §11.3–§11.4 again first.
1. `ConnectedLensMonitorTool {action: "stop"}`.
2. Close the extra Previews you opened (`closePreview`), unless the user wants them.
3. Close the monitor panel if you opened it.
4. Restore `startMode = START_MENU`, remove debug prints, and save the project with `ls-clad:editor-api`'s `scripts/save-project-safe.ts` (ExecuteEditorCode `path`) — an inline `project.save()` is not the handoff save; confirm it reports saved.
5. Run `ls-clad:specs-sync-kit-validator` (`mode: pre-handoff`).

In the report, include one row per gate:

| Gate | Status | Monitor evidence (user count, host, entityId → owner / value) | Per-pane evidence (pane → query result) | Edited after this check? (must be no) |
|---|---|---|---|---|

## Report

Append to the build handoff. Never infer a value; use `unknown` or `false` when
a tool result did not establish it.

Use the installer’s evidence contract; record any `recipes_copied`.
