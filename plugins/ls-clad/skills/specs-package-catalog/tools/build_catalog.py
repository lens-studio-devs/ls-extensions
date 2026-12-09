#!/usr/bin/env python3
# Copyright 2026 Specs Inc.
# SPDX-License-Identifier: Apache-2.0
"""Build catalog.json -- which Specs package covers which capability -- from package READMEs.

Every Specs package ships a README whose ``## Usage`` section carries an ``### Applicability``
paragraph ("use X for Y; use Z instead for W"). This script copies the FIRST paragraph of that
section, the package's companion packages (``package_dependencies.json``) and the CLAD skills its
README links, so the catalog never restates API details (those stay in the installed package).

    python3 build_catalog.py --root <packages checkout> [--root <another packages checkout> ...]
                             [--out ../catalog.json] [--check]

Primary workflows and examples companions (``examples``: package -> the companion package that carries
its working examples) come from workflows.json; package APIs remain in installed docs.
Standard library only; entries are checked against the shape in catalog.schema.json.

Packages whose README has no Applicability section come from ``frameworks.json`` instead.
Only package folders directly under ``<root>/<Pkg>/Assets/`` are catalogued, so
folders such as ``_internal`` / ``_hidden`` never enter the public catalog. ``--check`` exits 1
when the committed catalog or ``references/package-router.md`` (the master-router table, rendered
from the catalog) differs from a fresh build; ``--table-only [--check]`` needs no package roots.
"""

from __future__ import annotations

import argparse
import json
import re
import sys
from pathlib import Path

HERE = Path(__file__).resolve().parent
DEFAULT_OUT = HERE.parent / "catalog.json"
# Skill-owned entries for packages whose README lacks an Applicability section (README wins).
FALLBACK = HERE.parent / "frameworks.json"
WORKFLOWS = HERE.parent / "workflows.json"
DEFAULT_TABLE = HERE.parent / "references" / "package-router.md"


SKILL_LINK = re.compile(r"\[([a-z0-9-]+)\]\([^)]*/skills/([a-z0-9-]+)/SKILL\.md\)")
SENTENCE_END = re.compile(r"(?<=[.!?])\s+")


def section(markdown: str, heading: str) -> str:
    """Body of ``### <heading>`` up to the next heading (any level)."""
    match = re.search(rf"^### {re.escape(heading)}\s*\n(.*?)(?=^#{{1,6}} |\Z)", markdown, re.M | re.S)
    return match.group(1).strip() if match else ""


def first_paragraph(text: str, max_sentences: int = 3) -> str:
    paragraph = re.split(r"\n\s*\n", text.strip(), maxsplit=1)[0]
    paragraph = " ".join(line.strip() for line in paragraph.splitlines())
    sentences = SENTENCE_END.split(paragraph)
    return " ".join(sentences[:max_sentences]).strip()


def package_entry(package_dir: Path) -> dict | None:
    readme = package_dir / "README.md"
    if not readme.is_file():
        readme = package_dir / "Readme.md"
    if not readme.is_file():
        return None
    text = readme.read_text(encoding="utf-8")
    use_when = first_paragraph(section(text, "Applicability"))
    if not use_when:
        return None
    companions: list[str] = []
    deps = package_dir / "package_dependencies.json"
    if deps.is_file():
        companions = sorted({d["name"] for d in json.loads(deps.read_text(encoding="utf-8")).get("dependencies", [])})
    related = sorted({m.group(2) for m in SKILL_LINK.finditer(section(text, "Related CLAD skills"))})
    return {
        "name": package_dir.name.removesuffix(".lspkg"),
        "use_when": use_when,
        "companions": companions,
        "related_skills": related,
    }


def build(roots: list[Path], fallback: Path = FALLBACK, workflows: Path = WORKFLOWS) -> dict:
    entries: dict[str, dict] = {}
    for root in roots:
        candidates = set(root.glob("*/Assets/*.lspkg"))
        candidates.update(path.parent for path in root.glob("*/Assets/*/package.native"))
        for package_dir in sorted(candidates):
            if package_dir.parent.parent.name.startswith(("_", ".")):
                continue
            entry = package_entry(package_dir)
            if entry is not None:
                entries.setdefault(entry["name"], entry)
    if fallback.is_file():
        for entry in json.loads(fallback.read_text(encoding="utf-8"))["packages"]:
            entries.setdefault(entry["name"], entry)
    routes = json.loads(workflows.read_text(encoding="utf-8")) if workflows.is_file() else {"workflows": {}}
    check_routes(routes)
    examples = routes.get("examples", {})
    for entry in entries.values():
        workflow = routes["workflows"].get(entry["name"])
        entry["workflow_skill"] = workflow
        if workflow:
            entry["related_skills"] = sorted(set(entry["related_skills"]) | {workflow})
        for name in entry["related_skills"]:
            if not (HERE.parent.parent / name / "SKILL.md").is_file():
                raise ValueError(f"{entry['name']} references missing skill {name}")
        entry["examples_package"] = examples.get(entry["name"])
    for package, companion in examples.items():
        if package in entries and companion not in entries:
            raise ValueError(
                f"workflows.json: examples companion {companion!r} of {package!r} is not a catalogued package"
            )
    catalog = {"$schema": "./catalog.schema.json", "packages": [entries[name] for name in sorted(entries)]}
    check_catalog(catalog)
    return catalog


NAME = re.compile(r"^[A-Za-z0-9]+$")
SKILL_NAME = re.compile(r"^[a-z0-9-]+$")


def check_routes(routes: dict) -> None:
    workflows = routes.get("workflows") if isinstance(routes, dict) else None
    if not isinstance(workflows, dict):
        raise ValueError("workflows.json needs a 'workflows' object")
    for package, skill in workflows.items():
        if not NAME.match(package) or not (isinstance(skill, str) and SKILL_NAME.match(skill)):
            raise ValueError(f"workflows.json: bad route {package!r} -> {skill!r}")
    examples = routes.get("examples", {})
    if not isinstance(examples, dict):
        raise ValueError("workflows.json: 'examples' must be an object (package -> examples package)")
    for package, companion in examples.items():
        if not NAME.match(package) or not (isinstance(companion, str) and NAME.match(companion)):
            raise ValueError(f"workflows.json: bad examples companion {package!r} -> {companion!r}")
        if companion == package:
            raise ValueError(f"workflows.json: {package!r} cannot be its own examples companion")


def check_catalog(catalog: dict) -> None:
    """The catalog.schema.json shape, checked with the standard library."""
    fields = {"name", "use_when", "companions", "related_skills", "workflow_skill", "examples_package"}
    packages = catalog.get("packages")
    if not isinstance(packages, list) or not packages:
        raise ValueError("catalog needs a non-empty 'packages' list")
    names = {entry.get("name") for entry in packages if isinstance(entry, dict)}
    for entry in packages:
        if not isinstance(entry, dict) or set(entry) != fields:
            raise ValueError(f"catalog entry must have exactly {sorted(fields)}: {entry!r}")
        if not NAME.match(entry["name"]):
            raise ValueError(f"bad package name {entry['name']!r}")
        if not isinstance(entry["use_when"], str) or len(entry["use_when"]) < 20:
            raise ValueError(f"{entry['name']}: use_when must be at least 20 characters")
        for key in ("companions", "related_skills"):
            values = entry[key]
            if (
                not isinstance(values, list)
                or len(values) != len(set(values))
                or not all(isinstance(v, str) for v in values)
            ):
                raise ValueError(f"{entry['name']}: {key} must be a list of unique strings")
        if any(not SKILL_NAME.match(v) for v in entry["related_skills"]):
            raise ValueError(f"{entry['name']}: bad related skill name")
        workflow = entry["workflow_skill"]
        if workflow is not None and not (isinstance(workflow, str) and SKILL_NAME.match(workflow)):
            raise ValueError(f"{entry['name']}: bad workflow_skill {workflow!r}")
        companion = entry["examples_package"]
        if companion is not None and (companion == entry["name"] or companion not in names):
            raise ValueError(f"{entry['name']}: examples_package {companion!r} must name another catalogued package")


def summary(use_when: str, limit: int = 140) -> str:
    """One scannable line: the first sentence of ``use_when`` without markdown emphasis."""
    line = SENTENCE_END.split(use_when.replace("**", "").replace("`", ""))[0].strip()
    if len(line) > limit:
        line = line[: limit - 1].rsplit(" ", 1)[0].rstrip(",;:-") + "…"
    return line.replace("|", "/")


def render_table(catalog: dict) -> str:
    """Markdown master-router table: one line per package, generated from catalog.json."""
    rows = [
        "<!--",
        "Copyright 2026 Specs Inc.",
        "SPDX-License-Identifier: Apache-2.0",
        "GENERATED by tools/build_catalog.py from catalog.json -- do not edit; rerun the tool.",
        "-->",
        "",
        "# Package router",
        "",
        "One line per package: what it is for, the skill that routes to it, and the companion package",
        "that carries its working examples when it ships none of its own. `direct` means no",
        "primary workflow: call [ensure-package-installed](../../ensure-package-installed/SKILL.md)",
        "and follow its documentation handoff. The installed README owns the API. A package whose",
        "`Examples` column names a companion has no example scripts of its own. In a build, the plan",
        "selects the companion for a composition the request asks for; outside a build, ensure it",
        "before writing such a pattern.",
        "",
        "| Package | Use for | Route | Examples |",
        "| --- | --- | --- | --- |",
    ]
    for entry in catalog["packages"]:
        route = f"`{entry['workflow_skill']}`" if entry["workflow_skill"] else "direct"
        examples = entry["examples_package"] or "—"
        rows.append(f"| {entry['name']} | {summary(entry['use_when'])} | {route} | {examples} |")
    return "\n".join(rows) + "\n"


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(description=__doc__.split("\n\n")[0])
    parser.add_argument("--root", type=Path, action="append", help="package checkout root")
    parser.add_argument("--out", type=Path, default=DEFAULT_OUT)
    parser.add_argument("--table", type=Path, default=DEFAULT_TABLE, help="master-router table output")
    parser.add_argument("--check", action="store_true", help="fail when --out or --table is stale")
    parser.add_argument(
        "--table-only", action="store_true", help="only (re)generate/check the table from the committed catalog"
    )
    args = parser.parse_args(argv)
    if args.table_only:
        catalog = json.loads(args.out.read_text(encoding="utf-8"))
        rendered_table = render_table(catalog)
        return _write_or_check(args.table, rendered_table, args.check)
    if not args.root:
        parser.error("--root is required unless --table-only")
    catalog = build(args.root)
    rendered = json.dumps(catalog, indent=2, ensure_ascii=False) + "\n"
    status = _write_or_check(args.out, rendered, args.check)
    status |= _write_or_check(args.table, render_table(catalog), args.check)
    return status


def _write_or_check(path: Path, rendered: str, check: bool) -> int:
    if check:
        current = path.read_text(encoding="utf-8") if path.exists() else ""
        if current != rendered:
            print(f"{path} is stale; re-run build_catalog.py", file=sys.stderr)
            return 1
        return 0
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_text(rendered, encoding="utf-8")
    print(f"wrote {path}")
    return 0


if __name__ == "__main__":
    sys.exit(main())
