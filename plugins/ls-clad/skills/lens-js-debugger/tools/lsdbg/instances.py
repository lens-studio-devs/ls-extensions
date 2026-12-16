# Copyright 2026 Specs Inc.
# SPDX-License-Identifier: Apache-2.0

"""Find the CDP port of the Lens Studio instance that has the current project open.

On Lens Studio 5.26 and later, each running instance binds its own debug port and
writes it to the open project's `.vscode/launch.json`. An instance cannot share a
project with another, so the project's file names exactly one instance.

Lens Studio before 5.26 always listens on 9222 and never rewrites `launch.json`, so a
project last opened in 5.26 or later keeps a port that the older instance does not
use. The version comes from `studioVersion` in the project's `ls-live-instance.json`,
which the instance that has the project open writes.
"""

from __future__ import annotations

import json
from pathlib import Path
from typing import Optional

DEFAULT_PORT = 9222
LAUNCH_JSON = Path(".vscode") / "launch.json"
LIVE_INSTANCE_RECORD = "ls-live-instance.json"
# The first Lens Studio version that writes its debug port to launch.json.
# Delete the version check when the public Lens Studio build is 5.26 or later.
FIRST_LAUNCH_JSON_VERSION = (5, 26)
# Carries the parent's resolved port to the detached daemon, whose cwd may differ.
INTERNAL_PORT_ENV = "LSDBG_INTERNAL_PORT"


def find_project_dir(start: Path) -> Optional[Path]:
    """Return the nearest directory at or above `start` that holds a `.esproj` file."""
    for directory in (start, *start.parents):
        try:
            if any(directory.glob("*.esproj")):
                return directory
        except OSError:
            continue
    return None


def read_launch_port(project_dir: Path) -> Optional[int]:
    """Return the first valid `configurations[].port` in the project's launch.json."""
    try:
        data = json.loads((project_dir / LAUNCH_JSON).read_text(encoding="utf-8"))
    except (OSError, UnicodeDecodeError, ValueError):
        return None
    configurations = data.get("configurations") if isinstance(data, dict) else None
    if not isinstance(configurations, list):
        return None
    for configuration in configurations:
        if not isinstance(configuration, dict):
            continue
        port = configuration.get("port")
        if isinstance(port, int) and not isinstance(port, bool) and 0 < port < 65536:
            return port
    return None


def read_studio_version(project_dir: Path) -> Optional[tuple[int, int]]:
    """Return (major, minor) from `studioVersion` in the project's ls-live-instance.json."""
    try:
        data = json.loads((project_dir / LIVE_INSTANCE_RECORD).read_text(encoding="utf-8"))
    except (OSError, UnicodeDecodeError, ValueError):
        return None
    version = data.get("studioVersion") if isinstance(data, dict) else None
    if not isinstance(version, str):
        return None
    parts = version.strip().split(".")
    if len(parts) < 2 or not all(part.isdigit() for part in parts[:2]):
        return None
    return int(parts[0]), int(parts[1])


def resolve_port(start: Path) -> int:
    """Return the project's Lens Studio debug port, or DEFAULT_PORT when none is recorded."""
    project_dir = find_project_dir(start)
    if project_dir is None:
        return DEFAULT_PORT
    version = read_studio_version(project_dir)
    if version is not None and version < FIRST_LAUNCH_JSON_VERSION:
        return DEFAULT_PORT
    port = read_launch_port(project_dir)
    return DEFAULT_PORT if port is None else port
