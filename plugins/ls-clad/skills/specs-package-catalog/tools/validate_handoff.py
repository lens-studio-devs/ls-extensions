#!/usr/bin/env python3
# Copyright 2026 Specs Inc.
# SPDX-License-Identifier: Apache-2.0
"""Check the plan's package selection: a list of catalog package names. Standard library only."""

from __future__ import annotations

import argparse
import json
import sys
from pathlib import Path

HERE = Path(__file__).resolve().parent.parent


def load_catalog() -> dict:
    return json.loads((HERE / "catalog.json").read_text(encoding="utf-8"))


def validate_selection(selected: object, catalog: dict) -> list[str]:
    """Return the selected names; raise ValueError on a malformed, unknown or duplicate selection."""
    if not isinstance(selected, list):
        raise ValueError("script_plan.packages must be a list of package names ([] for none)")
    known = {entry["name"] for entry in catalog["packages"]}
    seen: list[str] = []
    for name in selected:
        if not isinstance(name, str) or not name:
            raise ValueError(f"package selections are names, got {name!r}")
        if name not in known:
            raise ValueError(f"{name}: not in the package catalog; search again with find_packages.py")
        if name in seen:
            raise ValueError(f"duplicate package selection: {name}")
        seen.append(name)
    return seen


def examples_companions(selected: list[str], catalog: dict) -> dict[str, list[str]]:
    """Examples companions the selection implies but does not include: {companion: [packages it serves]}."""
    by_name = {entry["name"]: entry for entry in catalog["packages"]}
    implied: dict[str, list[str]] = {}
    for name in selected:
        companion = by_name[name].get("examples_package")
        if companion and companion not in selected:
            implied.setdefault(companion, []).append(name)
    return implied


def main() -> int:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--plan", required=True, type=Path)
    args = parser.parse_args()
    try:
        plan = json.loads(args.plan.read_text(encoding="utf-8"))
        catalog = load_catalog()
        names = validate_selection(plan["script_plan"]["packages"], catalog)
    except (ValueError, KeyError, TypeError, OSError) as error:
        print(f"Invalid package handoff: {error}", file=sys.stderr)
        return 1
    print(f"Package handoff valid: {', '.join(names) or 'no packages'}")
    for companion, served in examples_companions(names, catalog).items():
        print(
            f"Examples companion not selected: {companion} carries the working examples of "
            f"{', '.join(served)}; the plan did not select it, so it is not installed and a step that "
            "needs one of its patterns reports a documentation gap."
        )
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
