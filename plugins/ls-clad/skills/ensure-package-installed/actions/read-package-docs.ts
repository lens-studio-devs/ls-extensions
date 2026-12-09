// Read an installed package's README, Docs/, declarations, examples and source through Lens Studio's own
// package API (AssetImportMetadata.getNativePackageItems) — no unzipping, no globbing Cache/ by hand.
//
// args: { package: string, aliases?: string[], files?: string[], all?: boolean, maxBytes?: number,
//         offset?: number, source?: boolean, match?: string, outline?: boolean }
//   package  installed package name (exact, case-insensitive; a trailing " <n>" copy suffix or ".vX.Y.Z" is ignored)
//   aliases  pre-4.0 names (see /specs-package-renames) so a package still installed under its legacy name resolves
//   files    paths to read, relative to the package root (docs, declarations, or source/example files from a listing)
//   all      read every doc file, root README first (capped by maxBytes)
//   maxBytes total content cap per call, default 32000 (keeps the result inline; read 1–2 files per call).
//            A file that does not fit the remaining budget is listed in `skipped` and the read
//            continues with the next file, so a smaller later file is still read.
//   offset   character offset into the requested file (page one large file: offset 0, then `partial.nextOffset`)
//   source   also list the package's own code: example and script files (.ts/.js), prefabs and
//            scenes, example folders first, as `source: [{path}]`; `files` can then read any of them
//   match    with `source` / `outline`, keep only paths containing this text (case-insensitive), e.g. "Examples/"
//   outline  an API outline of the package's TypeScript (no implementation): per file, its exported
//            classes/interfaces/enums/types/functions and their public members with signatures.
//            A .d.ts-like summary for packages that ship no declarations; honours `match`.
// Declarations: any `.d.ts` the package ships is always listed as `declarations: [{path}]` and can
//            be read with `files`; they are shorter than source and exact.
// With neither `files` nor `all`, returns the listing only (plus `source` / `outline` when asked).
// Order of truth: docs, then declarations (shipped .d.ts, else `outline`), then examples, then
// source. Read source only for what the earlier tiers do not show.
//
// Every requested path ends in exactly one of `files`, `missing`, `skipped` or `readErrors`.
// Returns { package, version, matchedName, fileRoot, docs: [{path, bytes}], examples: {count, docsTopic},
//           declarations?, source?, outline?, files?: {path: text}, missing?: [path],
//           skipped?: [{path, chars, maxBytes}], partial?: {path, offset, nextOffset, chars},
//           outlineSkipped?: [{path, chars, maxBytes}], readErrors?: [{path, error}], truncated?, hint? }
// or { error } (missing / ambiguous / bad args). When the package ships no README and no Docs/,
// the result carries `error` next to the listing and any requested tiers (the documentation-gap case).
//
// Nothing is dropped silently. A file that does not fit is listed in `skipped` (request it in its own
// call). A call for ONE file, or a call with `offset`, never skips: it returns a window of that file plus
// `partial` (page on with `offset: partial.nextOffset`), so a file of any size can be read.
// `fileRoot` is the absolute folder of the copy Lens Studio loads: `fileRoot/<path>` is a plain file,
// so a large listed file can also be read by line range with a file tool. Read only paths this action
// listed; never list, grep or edit under fileRoot.

function invalidArgs(error: string) {
    return { error: `invalid args: ${error}` };
}

const input = args as any;
if (input === null || typeof input !== "object" || Array.isArray(input)) {
    return invalidArgs("args must be a JSON object");
}
if (typeof input.package !== "string" || input.package.trim().length === 0) {
    return invalidArgs("package must be a non-empty string");
}
const stringArray = (v: unknown) =>
    Array.isArray(v) && v.every((s) => typeof s === "string" && s.trim().length > 0);
if (input.aliases !== undefined && !stringArray(input.aliases)) {
    return invalidArgs("aliases must be an array of non-empty strings when provided");
}
if (input.files !== undefined && !stringArray(input.files)) {
    return invalidArgs("files must be an array of non-empty strings when provided");
}
if (input.match !== undefined && typeof input.match !== "string") {
    return invalidArgs("match must be a string when provided");
}
if (input.maxBytes !== undefined && (typeof input.maxBytes !== "number" || !(input.maxBytes > 0))) {
    return invalidArgs("maxBytes must be a positive number when provided");
}
if (
    input.offset !== undefined &&
    (typeof input.offset !== "number" || !(input.offset >= 0) || Math.floor(input.offset) !== input.offset)
) {
    return invalidArgs("offset must be a non-negative integer when provided");
}

// Ignore a trailing " <n>" copy suffix and a ".vX.Y.Z" file-name version (a package installed from a
// versioned file keeps that name).
const normName = (s: string) =>
    s.trim().replace(/\s+\d+$/, "").replace(/\.v\d+\.\d+\.\d+$/i, "").toLowerCase();
const wanted = new Set<string>([input.package, ...(input.aliases ?? [])].map(normName));
const maxBytes: number = input.maxBytes ?? 32000;
const offset: number = input.offset ?? 0;

const model = pluginSystem.findInterface(Editor.Model.IModel);

// Candidate descriptors, matched on packageName (a packed descriptor's own file is always package.native).
const matches: Editor.Assets.NativePackageDescriptor[] = [];
for (const asset of model.project.assetManager.assets) {
    if (asset.getTypeName() !== "NativePackageDescriptor") {
        continue;
    }
    const descriptor = asset as Editor.Assets.NativePackageDescriptor;
    if (wanted.has(normName(descriptor.packageName))) {
        matches.push(descriptor);
    }
}
if (matches.length === 0) {
    return { error: `package not installed: ${input.package}` };
}
if (matches.length > 1) {
    return {
        error: `ambiguous: ${matches.length} installed copies match ${input.package}`,
        copies: matches.map((d) => ({
            name: d.packageName,
            root: String(d.fileMeta?.nativePackageRoot?.sourcePath ?? ""),
        })),
    };
}

const descriptor = matches[0];
const fm = descriptor.fileMeta;
const root = fm ? (fm.isPackageRoot ? fm : fm.nativePackageRoot) : undefined;
if (!root) {
    return { error: `could not resolve the package root for ${descriptor.packageName}` };
}

const projectDir = String(model.project.projectDirectory).replace(/[\\/]+$/, "");
const toAbsolute = (p: Editor.Path): string => {
    const s = String(p).replace(/\\/g, "/");
    if (s.startsWith("/") || /^[A-Za-z]:\//.test(s)) {
        return s;
    }
    return `${projectDir}/${s.replace(/^(\.\.\/)+/, "")}`;
};

// Inner path relative to the package root: everything after the last "/Data/" of the extracted
// location, minus the "Package/Assets/" or "Assets/" prefix packages carry inside.
const innerPath = (p: Editor.Path): string => {
    const s = String(p).replace(/\\/g, "/");
    const i = s.lastIndexOf("/Data/");
    const rel = i >= 0 ? s.slice(i + "/Data/".length) : s;
    return rel.replace(/^Package\/Assets\//, "").replace(/^Assets\//, "");
};
const DOC_ROOT = /^(readme[^/]*\.md|agents\.md|claude\.md|package\.native|package_dependencies\.json)$/i;
const EXAMPLE_DIR = /(^|\/)examples?\//i;
// Demo-prefab scaffolding the 4.0 packages carry under Example/ (guide panel, carousel, credentials
// warning). It is not a usage example of the package, so it does not count as one.
const DEMO_SCAFFOLDING = /(^|\/)examples?\/(GuideDismissPanel|ExampleCarousel|CredentialsWarning)\//i;
const isDoc = (rel: string) => DOC_ROOT.test(rel) || /^docs\//i.test(rel);
const isSource = (rel: string) => /\.(ts|js|prefab|scene)$/i.test(rel) && !/\.d\.ts$/i.test(rel);
const isDeclaration = (rel: string) => /\.d\.ts$/i.test(rel);
const isOutlineable = (rel: string) => /\.ts$/i.test(rel) && !isDeclaration(rel);
// An examples package (InteractionKitExamples, SnapCloudExamples, …) is examples throughout, not only
// under an Example(s)/ folder.
const isExamplesPackage = /examples$/i.test(descriptor.packageName);
const isExample = (rel: string) =>
    isSource(rel) && !DEMO_SCAFFOLDING.test(rel) && (isExamplesPackage || EXAMPLE_DIR.test(rel));

const fs = await import("LensStudio:FileSystem");
const items = root.getNativePackageItems(Editor.Model.AssetImportMetadata.PackageIterate.Deep);

const docs: Array<{ path: string; bytes: number; abs: string }> = [];
const source: Array<{ path: string; bytes: number; abs: string }> = [];
const declarations: Array<{ path: string; bytes: number; abs: string }> = [];
const outlineFiles: Array<{ path: string; abs: string }> = [];
// Every item the package ships, so `files` can read any path a listing returned (a listing made with
// `source: true` or another `match` than this call).
const anyItem = new Map<string, { path: string; bytes: number; abs: string }>();
const rootVotes = new Map<string, number>();
let exampleFiles = 0;
let docsExamplesTopic: string | undefined;
const matchText = typeof input.match === "string" ? input.match.toLowerCase() : "";
for (const item of items) {
    const rel = innerPath(item.sourcePath);
    const abs = toAbsolute(item.sourcePath);
    anyItem.set(rel.toLowerCase(), { path: rel, bytes: -1, abs });
    if (abs.endsWith(`/${rel}`)) {
        const fileRoot = abs.slice(0, abs.length - rel.length - 1);
        rootVotes.set(fileRoot, (rootVotes.get(fileRoot) ?? 0) + 1);
    }
    const matches = !matchText || rel.toLowerCase().includes(matchText);
    if (isExample(rel)) {
        exampleFiles += 1;
    }
    if (isDeclaration(rel)) {
        declarations.push({ path: rel, bytes: -1, abs });
        continue;
    }
    if (input.outline && isOutlineable(rel) && matches) {
        outlineFiles.push({ path: rel, abs });
    }
    if (input.source && isSource(rel) && matches) {
        source.push({ path: rel, bytes: -1, abs });
        continue;
    }
    if (!isDoc(rel)) {
        continue;
    }
    if (/^docs\/examples?\.md$/i.test(rel)) {
        docsExamplesTopic = rel;
    }
    let bytes = -1;
    try {
        bytes = fs.readFile(new Editor.Path(abs)).length;
    } catch (e) {
        bytes = -1;
    }
    docs.push({ path: rel, bytes, abs });
}
// Root README first, then AGENTS.md / CLAUDE.md, then Docs/, then descriptor files.
const docRank = (rel: string) =>
    /^readme[^/]*\.md$/i.test(rel) ? 0 : /^(agents|claude)\.md$/i.test(rel) ? 1 : /^docs\//i.test(rel) ? 2 : 3;
docs.sort((a, b) => docRank(a.path) - docRank(b.path) || a.path.localeCompare(b.path));
// Documentation means a README or a Docs/ entry; package.native and package_dependencies.json are
// listed but every package has them, so they do not count.
const hasDocumentation = docs.some((d) => docRank(d.path) === 0 || docRank(d.path) === 2);
const examplesFirst = (a: { path: string }, b: { path: string }) => {
    const ea = EXAMPLE_DIR.test(a.path) ? 0 : 1;
    const eb = EXAMPLE_DIR.test(b.path) ? 0 : 1;
    return ea - eb || a.path.localeCompare(b.path);
};
source.sort(examplesFirst);
let fileRoot: string | undefined;
let bestVotes = 0;
for (const [candidate, votes] of rootVotes) {
    if (votes > bestVotes) {
        fileRoot = candidate;
        bestVotes = votes;
    }
}

const version = descriptor.version
    ? `${descriptor.version.major}.${descriptor.version.minor}.${descriptor.version.patch}`
    : "(none)";
const readErrors: Array<{ path: string; error: string }> = [];
const result: any = {
    package: descriptor.packageName,
    version,
    matchedName: descriptor.packageName,
    fileRoot: fileRoot ?? null,
    docs: docs.map(({ path, bytes }) => ({ path, bytes })),
    // Example scripts, prefabs and scenes of this package: everything in an examples package, else what
    // sits under an Example(s)/ folder (demo-prefab scaffolding excluded), plus its docs examples topic
    // when it ships one. count 0 = this package carries no example files itself: the catalog entry's
    // `examples_package` names the companion that does.
    examples: { count: exampleFiles, docsTopic: docsExamplesTopic ?? null },
};
if (declarations.length > 0) {
    declarations.sort((a, b) => a.path.localeCompare(b.path));
    result.declarations = declarations.map(({ path }) => ({ path }));
}
if (input.source) {
    result.source = source.map(({ path }) => ({ path }));
    if (exampleFiles === 0 && !isExamplesPackage) {
        result.hint =
            `${descriptor.packageName} ships no example scripts. Its docs examples topic (if listed) carries minimal ` +
            "snippets; working examples live in the companion package the catalog names as examples_package. " +
            "Ensure that package and read its docs and scripts; do not conclude that no example exists.";
    }
}
if (input.outline) {
    // Line-based outline: exported declarations, plus public members of exported classes/interfaces.
    const EXPORT = /^export\s+(?:default\s+)?(?:declare\s+)?(?:abstract\s+)?(class|interface|enum|type|function|const|let)\s+([A-Za-z0-9_$]+)[^{=;]*/;
    const MEMBER = /^\s+(?:@input[^\n]*?\s)?(?:(?:public|static|readonly|async|override|get|set)\s+)*([A-Za-z_$][A-Za-z0-9_$]*)\s*(<[^>]*>)?\s*([(:?!])/;
    const SKIP = /^\s+(?:private|protected|#)|^\s+_|^\s+(?:if|for|while|switch|return|const|let|var|this|super|throw|else|case|try|catch)\b/;
    const outline: Record<string, string[]> = {};
    const outlineSkipped: Array<{ path: string; chars: number; maxBytes: number }> = [];
    let usedOutline = 0;
    outlineFiles.sort(examplesFirst);
    for (const f of outlineFiles) {
        let text = "";
        try {
            text = fs.readFile(new Editor.Path(f.abs));
        } catch (e) {
            readErrors.push({ path: f.path, error: String(e) });
            continue;
        }
        const lines = text.split(/\r?\n/);
        const out: string[] = [];
        let depth = 0;
        let inExported = false;
        for (const raw of lines) {
            const line = raw.replace(/\/\/.*$/, "");
            const m = depth === 0 ? EXPORT.exec(line) : null;
            if (m) {
                out.push(m[0].trim().replace(/\s+/g, " "));
                inExported = m[1] === "class" || m[1] === "interface";
            } else if (inExported && depth === 1 && MEMBER.test(line) && !SKIP.test(line)) {
                out.push("  " + line.trim().replace(/\s*\{\s*$/, "").replace(/\s*=[^=>].*$/, "").replace(/\s+/g, " "));
            }
            const before = depth;
            for (const ch of line) {
                if (ch === "{") depth++;
                else if (ch === "}") depth = Math.max(0, depth - 1);
            }
            if (before > 0 && depth === 0) inExported = false;
        }
        if (out.length === 0) continue;
        const size = out.join("\n").length;
        if (usedOutline + size > maxBytes) {
            result.truncated = true;
            outlineSkipped.push({ path: f.path, chars: size, maxBytes });
            continue;
        }
        outline[f.path] = out;
        usedOutline += size;
    }
    result.outline = outline;
    if (outlineSkipped.length > 0) {
        result.outlineSkipped = outlineSkipped;
    }
}
if (!hasDocumentation) {
    result.error = `${descriptor.packageName} ships no README or Docs/`;
}

const toRead: string[] = input.all ? docs.map((d) => d.path) : input.files ?? [];
if (toRead.length > 0) {
    const byPath = anyItem;
    const files: Record<string, string> = {};
    const missing: string[] = [];
    const skipped: Array<{ path: string; chars: number; maxBytes: number }> = [];
    let partial: { path: string; offset: number; nextOffset: number; chars: number } | undefined;
    // Paging applies to a single-file request (or any request that passes `offset`).
    const paging = offset > 0 || (!input.all && toRead.length === 1);
    let used = 0;
    for (const want of toRead) {
        const doc = byPath.get(want.replace(/\\/g, "/").toLowerCase());
        if (!doc) {
            missing.push(want);
            continue;
        }
        let full: string;
        try {
            full = fs.readFile(new Editor.Path(doc.abs));
        } catch (e) {
            readErrors.push({ path: doc.path, error: String(e) });
            continue;
        }
        const text = offset > 0 ? full.slice(offset) : full;
        const budget = maxBytes - used;
        if (text.length <= budget) {
            files[doc.path] = text;
            used += text.length;
            continue;
        }
        // Does not fit. When paging, return a window of the first such file; otherwise report it
        // and keep reading, so a smaller later file is still returned.
        result.truncated = true;
        if (paging && partial === undefined && budget > 0) {
            files[doc.path] = text.slice(0, budget);
            partial = { path: doc.path, offset, nextOffset: offset + budget, chars: full.length };
            used += budget;
        } else {
            skipped.push({ path: doc.path, chars: full.length, maxBytes });
        }
    }
    result.files = files;
    if (offset > 0) {
        result.offset = offset;
    }
    if (missing.length > 0) {
        result.missing = missing;
    }
    if (partial) {
        result.partial = partial;
    }
    if (skipped.length > 0) {
        result.skipped = skipped;
    }
}
if (readErrors.length > 0) {
    result.readErrors = readErrors;
}
return result;
