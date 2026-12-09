#!/usr/bin/env python3
# Copyright 2026 Specs Inc.
# SPDX-License-Identifier: Apache-2.0
"""Return a bounded set of catalog candidates per query; selection remains an agent judgment.

    python3 find_packages.py --query "UI panel" --query "hand interaction" --query "persistent anchors"

One call can search several capabilities: repeat --query. Standard library only.
"""

from __future__ import annotations

import argparse
import json
import re
from pathlib import Path

HERE = Path(__file__).resolve().parent.parent


def words(text: str) -> set[str]:
    # Keep two-letter terms such as "ui", "ar" and "3d"; drop single characters.
    return {
        word.removesuffix("s") if len(word) > 3 else word
        for word in re.findall(r"[a-z0-9]+", text.lower())
        if len(word) > 1
    }


def search(catalog: dict, query: str, limit: int = 5) -> list[dict]:
    if not isinstance(query, str) or not 1 <= limit <= 10:
        raise ValueError("query must be text and limit 1-10")
    terms = words(query)
    if not terms:
        raise ValueError("query must contain a capability or package name")
    key = re.sub(r"[^a-z0-9]", "", query.lower())
    ranked = []
    for entry in catalog["packages"]:
        name = entry["name"].lower()
        score = 100 if key == name else 0
        score += 5 * sum((term in name) if len(term) > 2 else name.startswith(term) for term in terms)
        score += len(terms & words(entry["use_when"]))
        if score:
            ranked.append((score, entry))
    ranked.sort(key=lambda item: (-item[0], item[1]["name"]))
    return [entry for _, entry in ranked[:limit]]


def main() -> int:
    parser = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    parser.add_argument(
        "--query", required=True, action="append", help="capability or package name; repeat to search several"
    )
    parser.add_argument("--limit", type=int, default=5, choices=range(1, 11))
    args = parser.parse_args()
    catalog = json.loads((HERE / "catalog.json").read_text(encoding="utf-8"))
    try:
        results = {query: search(catalog, query, args.limit) for query in args.query}
    except ValueError as error:
        parser.error(str(error))
    print(json.dumps(results, indent=2, ensure_ascii=False))
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
