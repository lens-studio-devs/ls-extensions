---
name: ensure-package-installed
description: Verifies a Lens Studio package is installed, installs it from the Asset Library if missing, and returns the installed descriptor, version, and version-aligned package documentation. Use when a workflow depends on a specific Lens Studio package.
user-invocable: true
arguments:
  - name: package_name
    description: "Name of the package to ensure is installed (e.g., UIKit, InteractionKit)"
    required: true
---
<!--
Copyright 2026 Specs Inc.
SPDX-License-Identifier: Apache-2.0
-->

## Step 1: Check Installed Packages

Use `ListInstalledPackagesTool` with `includeDetails: false` to get all installed packages.

Compare `package_name` against each package's canonical descriptor name and
display name using an **exact case-insensitive match**. Never use a substring
match: similarly named examples, forks, and companion packages may all be
installed at once.

Also match the package's **other name** from `/specs-package-renames` (Lens Studio 5.25
renamed the Specs packages, e.g. `SpectaclesUIKit` -> `UIKit`). A package installed under its
legacy name counts as installed: record it and skip to Step 4. Never install the 4.0 package
beside its legacy copy. Treat a trailing ` <n>` (`UIKit 2`) as a second copy of the same
package and report it.

- Exactly one match: record its descriptor identity as "already installed" and
  skip to Step 4.
- More than one exact match: stop and report the ambiguous descriptors; do not
  choose one by list order.
- No exact match: continue to Step 2.

## Step 2: Search the Asset Library

If not installed, use `SearchLensStudioAssetLibrary` with the `package_name` as its
keyword filter and only the most recent versions, using the parameter names of the
loaded tool schema (for example `keywordFilter`, `onlyMostRecent`).

Apply the same exact case-insensitive match to the results, against the package name
**or its other name** from `/specs-package-renames`: the Asset Library can still list a
4.0 package under its legacy display name (`SpectaclesUIKit` with `UIKit.v4.0.1.lspkg`).
Continue only when exactly one entry matches; otherwise report the missing or ambiguous
results. Record its URI/identifier for verification.

## Step 3: Install the Package

Use `InstallLensStudioPackage` with the selected result's URI as `packageUri`,
following the loaded tool schema. For `assetName`, pass the **4.0 package name**
(`UIKit`, `InteractionKit`, `SyncKit`, … per `/specs-package-renames`) on a Lens Studio
5.25+ install, never a legacy display name copied from the search result: the name
becomes the `Packages/<name>.lspkg` folder that every `<name>.lspkg/...` import resolves
against. Do not put the display name in `packageUri`.

## Step 4: Verify Installation

Use `ListInstalledPackagesTool` with `includeDetails: false` and select the exact
descriptor identity recorded above. Fail if it is absent or ambiguous; do not
fall back to a fuzzy name match.

Return the matched package descriptor and installed version to the calling
workflow. The calling skill owns how the package is used; it builds from the
installed docs (handoff below) and checks an uncertain import or signature with one
`RecompileTypeScriptTool` run, not by reading `Cache/`.

When the installed version is older than the line the calling skill targets
(for example a pre-4.0 Specs package in a Lens Studio 5.25 project), report it
and follow `/specs-package-renames`. Update only on the user's confirmation,
through [`update-lens-packages`](../update-lens-packages/SKILL.md); never update
silently or replace a version the user is deliberately on.

## Package documentation handoff

Return the matched descriptor and installed version to the caller, then read the
package's documentation **through Lens Studio's package API**. An imported package
is a packed `.lspkg`, so `find`, `grep` and `Read` on `Packages/` cannot see its
README or `Docs/`; a search that comes back empty does not mean the package has no
documentation. **Never unzip the package** and do not glob `Cache/` by hand: ask
Lens Studio, which enumerates the package's items
(`AssetImportMetadata.getNativePackageItems`) for the copy the project actually
loads. Run the action with `ExecuteEditorCode`:

```text
ExecuteEditorCode({
  path: "<skill-dir>/actions/read-package-docs.ts",
  args: { package: "<name>", aliases: ["<legacy name>"], files: ["README.md"] }
})
```

`<skill-dir>` is this skill's directory (the folder that holds this `SKILL.md`); pass it
as an absolute path.

`aliases` takes the pre-4.0 name from `/specs-package-renames`. Omit `files` to get
only the listing: `docs` (every README, `AGENTS.md`, `package.native` and `Docs/**`
path with its size, root README first), `examples` (`count` of the package's own
example scripts, demo scaffolding excluded, and its `docsTopic` when it ships an
examples topic) and `fileRoot` (the absolute folder of the copy Lens Studio loads).
Pass `files` (paths relative to the package root, from a listing) to read them, or
`all: true` for every doc, up to `maxBytes` per call (default 32000, so the result
stays inline). Read one or two files per call. **Nothing is dropped silently:**
every requested path ends in exactly one of `files`, `missing`, `skipped` (did not
fit `maxBytes`: read it in its own call rather than treating it as missing) or
`readErrors` (failed to read). A call for one file never skips it: a file larger
than `maxBytes` comes back as a window plus `partial` (page on with
`offset: partial.nextOffset`). A large listed file can also be read by line range
with your file tool at `fileRoot/<path>`; read only paths the action listed, and
never list, grep or edit under `fileRoot`. It returns `{ error }` when the package
is not installed, several copies match (a ` 2` duplicate: report it), or the
package ships no README and no `Docs/`: treat that as the gap case below. If Lens
Studio is not running there is no package API; report that instead of falling back
to unzipping.

Then read the README in full, then its linked API-status or cheat-sheet topic and
only the focused documents needed for this task.

**Trust the docs.** Do not re-check a symbol the docs already show by reading
declarations or source; build from the docs and let one `RecompileTypeScriptTool` run
confirm imports and signatures. Look further only when the docs lack the topic or the
compile rejects an import or signature, and then only for that symbol.

**Order of truth: docs first, then the package's own code.** The installed package is the
only package knowledge; skills carry none (no copied scripts, snippets or API tables). Docs
come first because they are small and curated. When the docs do not show what you need (a
working example, an exact call sequence, how a component is wired), look it up in the same
installed package instead of writing it from memory, in this order:

1. **Declarations** for exact signatures: read any `.d.ts` the action lists under
   `declarations`; when the package ships none (most do not), run it with `outline: true`
   (and `match: "<area>"`) for a `.d.ts`-like outline of the exported classes and their
   public members — a few percent of the source size, no implementation.
2. **Examples** for working patterns: first the docs examples topic, then `source: true`
   (optionally `match: "Examples/"`), which lists example scripts, scripts, prefabs and
   scenes, example folders first; pass the paths you need in `files` to read them.
   **Several packages keep their working examples in a companion package**, named by
   the catalog entry's `examples_package` and the router table's `Examples` column.
   Installing the base package does not install the companion. **Inside a build,
   only the plan adds a companion** ([specs-plan-experience](../specs-plan-experience/SKILL.md)):
   when the companion is not among your `package_docs` entries, record a
   documentation gap for the pattern and do not install it. Outside a build, when the
   listing reports `examples.count: 0`, or the pattern is a composition the companion
   lists, run this skill for the companion (it installs like any package and does not
   auto-instantiate). Either way, read the companion's docs and the matching script
   when you have it, and record it in the evidence as `examples_package`. An empty `match: "Examples/"` listing on such a
   package is expected: it is not a documentation gap and not a reason to write the
   pattern from memory.
3. **Full source** only for what the outline and examples do not show. Large packages (for
example Snap Cloud) can be big: read the docs, then only the example files the task needs.
Never copy code from a skill or another package version. Discover relative `Docs/` links
from that README; never assume their layout. Re-run the action after any package
update. Call `ListInstalledPackagesTool` with `includeDetails: false`; the detailed
listing returns every installed package's full metadata, which a step then carries
in its context for the rest of the run.
The installed docs own dependencies, imports, APIs, lifecycle, prefab wiring,
examples, and workarounds. Resolve companion documentation when the caller
uses that companion's API; installation already resolves package dependencies.
Re-read the relevant topic immediately before implementation and after
compaction. Never edit generated `Cache/` files.

If the README or its linked `Docs/` are missing or insufficient:

- **Legacy package** (a pre-4.0 name from `/specs-package-renames`): follow its rule 5
  (recommend migrating to 4.0 once per project, only with the user's approval). Do not
  route to `update-lens-packages`, which refuses legacy packages.
- **Current package:** work with the installed version. Do not compare versions or
  upgrade a package to obtain documentation: every published version ships its own
  docs, so a missing topic is a gap in that version. Flag the gap in the completion
  report, and for that task only read the package's declarations, outline, examples or
  source through the action's tiers above (never by globbing `Cache/`).

Never substitute remembered
version-specific instructions from another skill. Reading `.d.ts` files because a
`find` found no README is the failure this step exists to prevent: run the action first.

### One read per build

A workflow that dispatches several steps collects package docs once and hands
the files down, so no step repeats the lookup. After every selected package is
installed, run one call:

```text
ExecuteEditorCode({
  path: "<skill-dir>/actions/collect-package-docs.ts",
  args: { packages: ["<name>", "<name>"], aliases: { "<name>": ["<legacy name>"] } }
})
```

It writes `<project>/.clad/package-docs/<Package>.md` for each package (the
installed version's README, then `Docs/cheat-sheet.md`; pass `topics` to include
others) and returns `packages[]` matching
[package-docs.schema.json](package-docs.schema.json): `package`, `version`,
`file`, `included`, `omitted`, `topics` (the other `Docs/` files, read on demand
with `read-package-docs.ts`), `examples`, and `gap` or `error` when there is
nothing to read. Forward `packages[]` unchanged as `package_docs`.

The workflow hands each step only the entries for the packages that step uses
(its spawn template says which); a step that needs no package docs gets `[]`.
A step that receives `package_docs` reads the listed files with its file tool in
its first turn and works from them. It calls `read-package-docs.ts` only for a
topic named in `topics` or `omitted` (for example `files: ["Docs/components.md"]`),
or for the rest of a file listed in `truncated` (pass its `nextOffset` as `offset`),
or for the gap procedure above when the docs do not cover the API it needs; it
does not list installed packages or re-read the README. The installed package is
packed: its docs are not files that `find` or `grep` can reach under
`Packages/` or `Cache/`, so an empty search means nothing and is never a reason
to read source. An entry with `gap` or `error` starts the gap procedure for
that package. In the evidence, a collected file counts as reading the paths in
its `included` list.

## Evidence for the calling workflow

Use [`package-evidence.schema.json`](package-evidence.schema.json) for
`package_doc_provenance`: one entry per package actually consulted, keyed by
canonical descriptor name. Record `installed_version` (`unknown` if unresolved),
`documentation_source` (`installed_package_readme` or `installed_source`),
`docs_read` (actual relative links), `installed_source_checked`,
`imports_verified`, and `documentation_gaps`. Set `installed_source_checked`
to `true` whenever you read package source or typings for an API (a grep
counts), and then name what the docs lacked in `documentation_gaps`: the schema
rejects a source read with no gap, so the gap list stays an honest work list for
the package owners. Record copied recipes separately
as optional `recipes_copied`, and the companion whose examples you read as optional
`examples_package` (that companion also gets its own entry). Never infer successful
checks from installation.
Before returning, write the step's `STEP_RESULT` file and check it against the schema:

```bash
python3 "<skill-dir>/tools/check_evidence.py" check .clad/steps/<step>.json
```

Fix every entry it reports and re-run it until it prints `"ok": true`. A step that consulted
no package docs returns `package_doc_provenance: {}` (the check treats a missing field the same
way); any other shape fails the check.
Merge evidence from every implementing step into the final build report;
retain gaps and flag inconsistent installed versions for resolution.

## Completion

Report:
- Package name
- Installed version
- Whether it was already installed or newly installed
- Installation status (success or failure)
- If failure: the search results found, and a suggestion to install manually via Window > Asset Library in Lens Studio
