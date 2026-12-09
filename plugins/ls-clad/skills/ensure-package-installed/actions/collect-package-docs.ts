// Copyright 2026 Specs Inc.
// SPDX-License-Identifier: Apache-2.0
//
// Collect the entry docs of several installed packages in ONE call and write one file per package
// under the project's `.clad/package-docs/`, so a build reads package docs once and every step gets
// the same files in its handoff instead of looking them up again.
//
// For each package the file holds the root README followed by the requested `Docs/` topics
// (default: cheat-sheet), read through Lens Studio's package API like read-package-docs.ts. The
// content is the INSTALLED version's own docs, so it always matches the code in the project.
//
// args: { packages: string[], aliases?: { [package]: string[] }, topics?: string[],
//         maxBytesPerPackage?: number, outDir?: string }
//   packages            installed package names (exact, case-insensitive; " <n>" and ".vX.Y.Z" suffixes ignored)
//   aliases             pre-4.0 names per package (see /specs-package-renames)
//   topics              `Docs/<topic>.md` files to include after the README, in order (default ["cheat-sheet"])
//   maxBytesPerPackage  cap for one package's file, default 24000; the README is kept first, a topic that
//                       does not fit is listed in `omitted` (read it with read-package-docs.ts); a README
//                       over the cap is cut and listed in `truncated` with the offset the rest starts at
//   outDir              folder for the files, default `<project>/.clad/package-docs`
//
// Returns { outDir, packages: [{ package, version, file, bytes, included: [path], omitted: [path],
//           topics: [path], examples: number, gap?: string, error?: string }] }
//   file     absolute path of the written file (absent on error)
//   topics   every other `Docs/` file the package ships (read on demand with read-package-docs.ts)
//   gap      set when the package ships no README and no Docs/ (the documentation-gap case)
//   error    not installed / ambiguous copies / write failure; the other packages are still collected
// or { error } for bad args.

function invalidArgs(error: string) {
    return { error: `invalid args: ${error}` };
}

const input = args as any;
if (input === null || typeof input !== "object" || Array.isArray(input)) {
    return invalidArgs("args must be a JSON object");
}
const stringArray = (v: unknown) =>
    Array.isArray(v) && v.every((s) => typeof s === "string" && s.trim().length > 0);
if (!stringArray(input.packages) || input.packages.length === 0) {
    return invalidArgs("packages must be a non-empty array of package names");
}
if (input.topics !== undefined && !stringArray(input.topics)) {
    return invalidArgs("topics must be an array of non-empty strings when provided");
}
if (
    input.aliases !== undefined &&
    (input.aliases === null || typeof input.aliases !== "object" || Array.isArray(input.aliases) ||
        !Object.values(input.aliases).every(stringArray))
) {
    return invalidArgs("aliases must be an object of package name -> string[] when provided");
}
if (
    input.maxBytesPerPackage !== undefined &&
    (typeof input.maxBytesPerPackage !== "number" || !(input.maxBytesPerPackage > 0))
) {
    return invalidArgs("maxBytesPerPackage must be a positive number when provided");
}
if (input.outDir !== undefined && (typeof input.outDir !== "string" || input.outDir.trim().length === 0)) {
    return invalidArgs("outDir must be a non-empty string when provided");
}

const topics: string[] = (input.topics ?? ["cheat-sheet"]).map((t: string) =>
    t.trim().replace(/^docs\//i, "").replace(/\.md$/i, "").toLowerCase());
const maxBytes: number = input.maxBytesPerPackage ?? 24000;

const normName = (s: string) =>
    s.trim().replace(/\s+\d+$/, "").replace(/\.v\d+\.\d+\.\d+$/i, "").toLowerCase();

const model = pluginSystem.findInterface(Editor.Model.IModel);
const fs = await import("LensStudio:FileSystem");
const projectDir = String(model.project.projectDirectory).replace(/[\\/]+$/, "");
const outDir: string = (input.outDir ?? `${projectDir}/.clad/package-docs`).replace(/[\\/]+$/, "");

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
const EXAMPLE_DIR = /(^|\/)examples?\//i;
const DEMO_SCAFFOLDING = /(^|\/)examples?\/(GuideDismissPanel|ExampleCarousel|CredentialsWarning)\//i;

const descriptors: Editor.Assets.NativePackageDescriptor[] = [];
for (const asset of model.project.assetManager.assets) {
    if (asset.getTypeName() === "NativePackageDescriptor") {
        descriptors.push(asset as Editor.Assets.NativePackageDescriptor);
    }
}

let outDirReady = true;
let outDirError = "";
try {
    const dir = new Editor.Path(outDir);
    if (!fs.exists(dir)) {
        fs.createDir(dir, { recursive: true });
    }
} catch (e) {
    outDirReady = false;
    outDirError = String(e);
}

const results: any[] = [];
for (const name of input.packages as string[]) {
    const wanted = new Set<string>([name, ...((input.aliases ?? {})[name] ?? [])].map(normName));
    const matches = descriptors.filter((d) => wanted.has(normName(d.packageName)));
    if (matches.length === 0) {
        results.push({ package: name, error: `package not installed: ${name}` });
        continue;
    }
    if (matches.length > 1) {
        results.push({ package: name, error: `ambiguous: ${matches.length} installed copies match ${name}` });
        continue;
    }
    const descriptor = matches[0];
    const fm = descriptor.fileMeta;
    const root = fm ? (fm.isPackageRoot ? fm : fm.nativePackageRoot) : undefined;
    if (!root) {
        results.push({ package: name, error: `could not resolve the package root for ${descriptor.packageName}` });
        continue;
    }
    const version = descriptor.version
        ? `${descriptor.version.major}.${descriptor.version.minor}.${descriptor.version.patch}`
        : "(none)";
    const isExamplesPackage = /examples$/i.test(descriptor.packageName);

    let readme: { path: string; abs: string } | undefined;
    const docFiles = new Map<string, { path: string; abs: string }>();
    let examples = 0;
    for (const item of root.getNativePackageItems(Editor.Model.AssetImportMetadata.PackageIterate.Deep)) {
        const rel = innerPath(item.sourcePath);
        if (/\.(ts|js|prefab|scene)$/i.test(rel) && !/\.d\.ts$/i.test(rel) && !DEMO_SCAFFOLDING.test(rel) &&
            (isExamplesPackage || EXAMPLE_DIR.test(rel))) {
            examples += 1;
        }
        if (/^readme[^/]*\.md$/i.test(rel)) {
            if (!readme || rel.toLowerCase() === "readme.md") {
                readme = { path: rel, abs: toAbsolute(item.sourcePath) };
            }
        } else if (/^docs\/[^/]+\.md$/i.test(rel)) {
            docFiles.set(rel.slice("docs/".length, -".md".length).toLowerCase(), { path: rel, abs: toAbsolute(item.sourcePath) });
        }
    }

    const entry: any = { package: descriptor.packageName, version, examples };
    if (!readme && docFiles.size === 0) {
        entry.gap = `${descriptor.packageName} ships no README or Docs/`;
        entry.included = [];
        entry.omitted = [];
        entry.topics = [];
        results.push(entry);
        continue;
    }

    const wantedFiles: Array<{ path: string; abs: string }> = [];
    if (readme) {
        wantedFiles.push(readme);
    }
    for (const topic of topics) {
        const doc = docFiles.get(topic);
        if (doc) {
            wantedFiles.push(doc);
        }
    }
    const otherTopics = [...docFiles.entries()]
        .filter(([topic]) => !topics.includes(topic))
        .map(([, doc]) => doc.path)
        .sort((a, b) => a.localeCompare(b));

    const included: string[] = [];
    const omitted: string[] = [];
    const truncated: Array<{ path: string; nextOffset: number }> = [];
    const parts: string[] = [];
    let used = 0;
    for (const doc of wantedFiles) {
        let text = "";
        try {
            text = fs.readFile(new Editor.Path(doc.abs));
        } catch (e) {
            omitted.push(doc.path);
            continue;
        }
        if (used + text.length > maxBytes && included.length > 0) {
            omitted.push(doc.path);
            continue;
        }
        if (used + text.length > maxBytes) {
            // The first file alone is over the cap: keep its head, and say where the rest starts.
            text = text.slice(0, maxBytes);
            truncated.push({ path: doc.path, nextOffset: maxBytes });
        }
        parts.push(`<!-- ===== ${descriptor.packageName}@${version} :: ${doc.path} ===== -->\n\n${text.trim()}\n`);
        included.push(doc.path);
        used += text.length;
    }
    const more = [...omitted, ...otherTopics];
    const cut = truncated.map((t) => `${t.path} is cut at ${t.nextOffset} characters (read the rest with ` +
        `read-package-docs.ts, files: ["${t.path}"], offset: ${t.nextOffset}). `).join("");
    const header =
        `<!-- Installed docs of ${descriptor.packageName}@${version}, collected once for this build by ` +
        `collect-package-docs.ts. Included: ${included.join(", ") || "none"}. ` + cut +
        (more.length > 0
            ? `Other topics: ${more.join(", ")}. Open one with the ExecuteEditorCode tool (a Lens Studio ` +
              `editor action, not a Node script): path <ls-clad plugin root>/skills/ensure-package-installed/` +
              `actions/read-package-docs.ts, args { package: "${descriptor.packageName}", files: ["<topic>"] }. ` +
              `These docs are not files under Packages/ or Cache/. `
            : "") +
        `Example files in this package: ${examples}. -->\n\n`;
    const body = header + parts.join("\n");

    entry.included = included;
    entry.omitted = omitted;
    if (truncated.length > 0) {
        entry.truncated = truncated;
    }
    entry.topics = otherTopics;
    entry.bytes = body.length;
    if (included.length === 0) {
        entry.error = `could not read any docs of ${descriptor.packageName}: ${omitted.join(", ")}`;
    } else if (!outDirReady) {
        entry.error = `could not create ${outDir}: ${outDirError}`;
    } else {
        const file = `${outDir}/${descriptor.packageName.replace(/[^A-Za-z0-9._-]+/g, "_")}.md`;
        try {
            fs.writeFile(new Editor.Path(file), body);
            entry.file = file;
        } catch (e) {
            entry.error = `could not write ${file}: ${String(e)}`;
        }
    }
    results.push(entry);
}

return { outDir, packages: results };
