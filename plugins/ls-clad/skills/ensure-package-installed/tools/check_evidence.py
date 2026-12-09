#!/usr/bin/env python3
# Copyright 2026 Specs Inc.
# SPDX-License-Identifier: Apache-2.0
"""Validate and merge `package_doc_provenance` from Specs build STEP_RESULT files.

Standard library only. The rules come from `package-evidence.schema.json` next to this
tool's skill; this file interprets the subset of JSON Schema keywords that schema uses.

  check_evidence.py check .clad/steps/scripts.json     # a step checks its own record
  check_evidence.py merge .clad/steps/*.json           # the orchestrator merges every step

Both print one JSON object. `check` exits 1 when any entry breaks the schema; `merge`
exits 1 when an entry breaks the schema or two steps report different installed versions.
"""

from __future__ import annotations

import argparse
import json
import sys
from pathlib import Path

SCHEMA_PATH = Path(__file__).resolve().parent.parent / "package-evidence.schema.json"
FIELD = "package_doc_provenance"

_TYPES = {
    "object": dict,
    "array": list,
    "string": str,
    "boolean": bool,
}


def _is_type(value: object, name: str) -> bool:
    if name == "boolean":
        return isinstance(value, bool)
    if isinstance(value, bool):
        return False
    return isinstance(value, _TYPES[name])


def validate(value: object, schema: dict, path: str = "$") -> list[str]:
    """Return every error for `value` against `schema` (the keyword subset this schema uses)."""
    errors: list[str] = []
    if "type" in schema and not _is_type(value, schema["type"]):
        return [f"{path}: expected {schema['type']}, got {type(value).__name__}"]
    if "const" in schema and value != schema["const"]:
        errors.append(f"{path}: must be {json.dumps(schema['const'])}")
    if "enum" in schema and value not in schema["enum"]:
        errors.append(f"{path}: must be one of {json.dumps(schema['enum'])}")
    if isinstance(value, str) and len(value) < schema.get("minLength", 0):
        errors.append(f"{path}: must not be empty")
    if isinstance(value, list):
        if len(value) < schema.get("minItems", 0):
            errors.append(f"{path}: needs at least {schema['minItems']} item(s)")
        if "items" in schema:
            for i, item in enumerate(value):
                errors += validate(item, schema["items"], f"{path}[{i}]")
    if isinstance(value, dict):
        for key in schema.get("required", []):
            if key not in value:
                errors.append(f"{path}: missing required field {key!r}")
        props = schema.get("properties", {})
        extra = schema.get("additionalProperties", True)
        for key, item in value.items():
            if key in props:
                errors += validate(item, props[key], f"{path}.{key}")
            elif extra is False:
                errors.append(f"{path}: unknown field {key!r}")
            elif isinstance(extra, dict):
                errors += validate(item, extra, f"{path}.{key}")
    for sub in schema.get("allOf", []):
        if "if" in sub:
            if not validate(value, sub["if"], path):
                errors += validate(value, sub.get("then", {}), path)
        else:
            errors += validate(value, sub, path)
    return errors


def load_step(path: Path) -> tuple[str, object]:
    data = json.loads(path.read_text(encoding="utf-8"))
    step = data.get("step", path.stem) if isinstance(data, dict) else path.stem
    evidence = data.get(FIELD, {}) if isinstance(data, dict) else None
    return str(step), evidence


def check(paths: list[Path], schema: dict) -> tuple[list[tuple[str, dict]], list[dict]]:
    records: list[tuple[str, dict]] = []
    errors: list[dict] = []
    for path in paths:
        try:
            step, evidence = load_step(path)
        except (OSError, ValueError) as exc:
            errors.append({"file": str(path), "error": f"unreadable STEP_RESULT: {exc}"})
            continue
        problems = validate(evidence, schema)
        if problems:
            errors.append({"file": str(path), "step": step, "errors": problems})
        else:
            records.append((step, evidence))
    return records, errors


def merge(records: list[tuple[str, dict]]) -> tuple[dict, list[dict]]:
    merged: dict[str, dict] = {}
    conflicts: list[dict] = []
    for step, evidence in records:
        for name, entry in evidence.items():
            if name not in merged:
                merged[name] = {**entry, "steps": [step]}
                for key in ("docs_read", "documentation_gaps", "recipes_copied"):
                    merged[name][key] = list(entry.get(key, []))
                continue
            out = merged[name]
            out["steps"].append(step)
            if entry["installed_version"] != out["installed_version"]:
                conflicts.append(
                    {
                        "package": name,
                        "error": "steps report different installed versions",
                        "versions": {
                            s: v
                            for s, v in (
                                (out["steps"][0], out["installed_version"]),
                                (step, entry["installed_version"]),
                            )
                        },
                    }
                )
            for key in ("docs_read", "documentation_gaps", "recipes_copied"):
                for item in entry.get(key, []):
                    if item not in out[key]:
                        out[key].append(item)
            out["installed_source_checked"] = out["installed_source_checked"] or entry["installed_source_checked"]
            out["imports_verified"] = out["imports_verified"] and entry["imports_verified"]
            if entry["documentation_source"] == "installed_source":
                out["documentation_source"] = "installed_source"
    for out in merged.values():
        if not out["recipes_copied"]:
            del out["recipes_copied"]
    return merged, conflicts


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    parser.add_argument("mode", choices=["check", "merge"])
    parser.add_argument("files", nargs="+", type=Path, help="STEP_RESULT JSON files")
    args = parser.parse_args(argv)
    schema = json.loads(SCHEMA_PATH.read_text(encoding="utf-8"))
    records, errors = check(args.files, schema)
    result: dict = {"ok": not errors, "errors": errors}
    if args.mode == "merge":
        merged, conflicts = merge(records)
        result.update({"ok": not errors and not conflicts, "conflicts": conflicts, FIELD: merged})
    print(json.dumps(result, indent=2))
    return 0 if result["ok"] else 1


if __name__ == "__main__":
    sys.exit(main())
