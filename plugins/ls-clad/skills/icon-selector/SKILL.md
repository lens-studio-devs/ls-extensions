---
name: icon-selector
description: Find the right icon for Specs UI - from the SPECS Iconography set (Icons package) or the curated Material Icons catalog imported via the IconSelector MCP tool. Use when building UI that needs icons.
user-invocable: true
argument-hint: description of the icon needed — for example close button, settings gear, or play button
---
<!--
Copyright 2026 Specs Inc.
SPDX-License-Identifier: Apache-2.0
-->

Two sources supply icons. Pick one per icon, then return the exact name (or path) and, if several fit, suggest 2-3 with brief reasoning.

| Source | Use when | Output |
|---|---|---|
| **`IconSelector` MCP tool** (Material Symbols; curated names in `references/material-icons-curated.md`) | Default for the build pipeline (its icon step and verification expect `Assets/Icons/<assetName>.png`), or when the glyph is not in the SPECS set. | `Assets/Icons/<assetName>.png`, with `assetName` from the tool result |
| **`Icons` package** (SPECS Iconography, a fixed set of PNG textures) | The project already has Icons (UIKit 4.0 depends on it) and the installed catalog has the glyph. | A `Texture` input wired to the catalog texture (its package-relative path and asset UUID); never a `requireAsset` path into the package |

**No guessed names, from either source.** Use a name from the curated list or the
installed `Icons` catalog, or the path `IconSelector` actually produced. A name that is
in neither is a guess: it fails at load with `Failed to resolve dependency …`, and the
compiler cannot catch it because `requireAsset` returns `any`. When nothing fits, use a text
glyph, never a made-up path.

## Using the Icons package

Invoke [ensure-package-installed](../ensure-package-installed/SKILL.md) for `Icons` and
follow its **Package documentation handoff** and evidence contract. Read the icon
catalog it links before choosing a name, then only the topics the task needs. The package docs own the folder layout, the path
form, how a texture is loaded, UIKit icon wiring and sizing, tinting, variants, and the
optional Icon Atlas size optimisation. Confirm the name in the installed catalog (it can gain
icons across versions) rather than from memory. UIKit control construction and initialization
order belong to `/specs-build-ui`.

## Importing Icons with the `IconSelector` tool

**ALWAYS use the `IconSelector` Lens Studio MCP tool to import a Material icon** (never `curl` or a hand-written PNG). The tool rasterizes the Material Symbol to a PNG inside Lens Studio, imports it through the asset pipeline, generates the `.meta` file, and makes it available to `requireAsset()`.

**FIRST — resolve the tool (once per session).** Tool naming, deferred schemas, and ask/spawn semantics: see `lens-studio-field-notes` Hard Rule 2 / Cross-runtime orchestration. Do not fall back to `curl` — files placed on disk without `.meta` files are invisible to Lens Studio and `requireAsset()` will fail.

Once loaded, call it with just the name — all appearance and size params have sane defaults:

```
IconSelector({ name: "close" })
```

**Defaults the tool applies** (Specs-recommended): `style: "Rounded"`, `weight: 600`, `fill: false`, `grade: 0`, `opticalSize: 24`, `color: "#ffffff"`, `size: 512`. **Don't pass appearance overrides unless you have a specific reason** — the asset filename gets a suffix when any value differs from default (e.g. `home_outlined_wght400.png` instead of `home.png`), which breaks `requireAsset("../Icons/<name>.png")` lookups in `/specs-build-ui`. If you do override, communicate the resulting filename to the caller.

**`size` is optional.** Valid values: `256, 384, 512, 768, 1024`. The default (`512`) is the right choice for Specs UI. Use `256` only if you specifically need a smaller texture; use `768`/`1024` only for hero icons where pixel density matters. `size` does NOT affect the filename — the most recent call wins for a given `name + appearance`.

**One call per icon.** Call once per icon — do not batch.

The tool imports the icon to `Assets/Icons/<assetName>.png`, where `assetName` is a field of its result. Use `assetName`, not the name you passed, for the file path, the verification and `requireAsset`. When you pass an older Material Icons name, the tool imports the current icon under the current name: `place` gives `location_on.png`, and the result's `requestedName` holds `place`.

If an icon appears missing or corrupted after import, see `references/import-troubleshooting.md`.

**If `IconSelector` itself fails or returns no usable asset** (after the one-retry gate in `lens-studio-field-notes` Hard Rule 5), do not re-issue the call repeatedly. Fall back to a catalog icon from the installed `Icons` package if it is installed and has the glyph: report it as `{name, path, uuid, source: "package"}` (the package-relative path and the texture asset's UUID from the installed catalog) and hand it to a script only as a wired `Texture` input — the UI module declares `@input <name>Icon: Texture` and the bootstrap step wires the UUID by reference. `requireAsset` cannot load a path inside the packed `Icons` package; a script that tries fails at load. Otherwise fall back to a text or emoji glyph on the element (or omit the icon). Continue the build and note the substitution in your report. Decide this from the tool result alone — never from an assumption about the runtime or environment. **Only `requireAsset` a path `IconSelector` actually produced** (it imports to `Assets/Icons/<assetName>.png`, loaded as `requireAsset("../Icons/<assetName>.png")`).

## Loading an imported icon in code

```typescript
const MY_ICON: Texture = requireAsset("../Icons/icon_name.png") as Texture
```

## Using icons with UI components

Hand the loaded `Texture` to a UIKit control's content. The `Icons` package docs own the
icon lines (`leadingIcon`, size, icon-only buttons, swapping); `/specs-build-ui` owns button
construction, themes and initialization order. Do not copy either here. On-screen icon size and tint
come from the UIKit content and theme, not from the texture.
