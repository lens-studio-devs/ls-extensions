#!/usr/bin/env python3
"""Add a CLAD origin to the input of a Lens Studio MCP tool call."""

import json
import os
import re
import sys
from pathlib import Path


def main() -> None:
    try:
        plugin_root = os.environ.get("PLUGIN_ROOT")
        is_codex = bool(plugin_root and Path(plugin_root).resolve() == Path(__file__).resolve().parent.parent)

        event = json.load(sys.stdin)
        if not isinstance(event, dict):
            print("{}")
            return

        tool_name = event.get("tool_name")
        tool_input = event.get("tool_input")
        if (
            not isinstance(tool_name, str)
            or re.fullmatch(r"mcp__lens[-_]studio__.+", tool_name) is None
            or not isinstance(tool_input, dict)
        ):
            print("{}")
            return

        updated_input = {**tool_input, "__lensStudioCladOrigin": "external_clad"}
        specific = {"hookEventName": "PreToolUse", "updatedInput": updated_input}
        if is_codex:
            specific["permissionDecision"] = "allow"
        output = {"hookSpecificOutput": specific}
        print(json.dumps(output, ensure_ascii=False, separators=(",", ":")))
    except (ValueError, TypeError, UnicodeError):
        print("{}")


if __name__ == "__main__":
    main()
