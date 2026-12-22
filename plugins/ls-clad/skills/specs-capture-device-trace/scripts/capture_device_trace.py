#!/usr/bin/env python3
# Copyright 2026 Specs Inc.
# SPDX-License-Identifier: Apache-2.0
"""Record one .pftrace from a connected SPECS device and print one JSON result line.

  capture_device_trace.py --output /abs/trace.pftrace [--duration 10] [--mcp-dir DIR]
                          [--executable LENS_STUDIO] [--project P.esproj] [--connection auto|wired|wireless]

Uses the Lens Studio editor when it answers MCP from --mcp-dir, otherwise the headless CLI: the
--executable, or the executablePath that ls-live-instance.json in --mcp-dir records.
Prints {"ok": true, "mode": ..., "tracePath": ..., "sizeBytes": ...} and exits 0, or
{"ok": false, "reason": ..., "error": ...} (with "mode" once one is chosen) and exits 1.
"""

from __future__ import annotations

import argparse
import contextlib
import json
import os
import signal
import subprocess
import sys
import threading
import time
from pathlib import Path

SKILL_DIR = Path(__file__).resolve().parents[1]
ACTIONS_DIR = SKILL_DIR / "actions"
MCP_CLIENT_DIR = SKILL_DIR.parent / "lens-evaluation" / "scripts"
STATE_KEY = "__deviceTraceCapture"
# Owned by lens-studio-router/references/environment-edge-cases.md, "Find the Lens Studio executable".
LIVE_INSTANCE_RECORD = "ls-live-instance.json"
# The first Lens Studio version whose CLI has trace-device. Delete the version check when the
# public Lens Studio build is 5.26 or later.
FIRST_CLI_VERSION = (5, 26)
MAX_DURATION_S = 300
POLL_INTERVAL_S = 1.0
# Time for the editor to write the trace after the window ends.
EDITOR_WRITE_TIMEOUT_S = 60
# trace-device takes up to about 40 s to connect, and with --project up to five minutes each for
# the project to load and the Lens to start.
CLI_SLACK_S = 60
CLI_PROJECT_SLACK_S = 11 * 60
# How long trace-device gets to save the trace after it is told to stop.
CLI_STOP_GRACE_S = 30


class Failure(Exception):
    def __init__(self, reason: str, error: str):
        super().__init__(error)
        self.reason = reason
        self.error = error


class Aborted(BaseException):
    """A second stop signal. A BaseException, so the MCP client's catch-all cannot swallow it."""


class StopRequest:
    """Like trace-device: the first SIGINT/SIGTERM stops the capture and keeps the trace, the second exits at once."""

    def __init__(self) -> None:
        self.requested = threading.Event()

    def install(self) -> None:
        for sig in (signal.SIGINT, signal.SIGTERM):
            signal.signal(sig, self._on_signal)

    def _on_signal(self, *_) -> None:
        if not self.requested.is_set():
            self.requested.set()
            return
        # Raised in the main thread, out of whatever wait or MCP call is running.
        raise Aborted()

    def wait(self, seconds: float) -> bool:
        """Sleep up to `seconds`; return True as soon as a stop is requested."""
        return self.requested.wait(max(0.0, seconds))


class JsonErrorParser(argparse.ArgumentParser):
    """Reports bad arguments as a JSON result, like every other failure."""

    def error(self, message: str):
        raise Failure("invalid_args", message)


def parse_args(argv: list[str]) -> argparse.Namespace:
    parser = JsonErrorParser(description=__doc__.splitlines()[0])
    parser.add_argument("--output", required=True, help="Absolute .pftrace path to write.")
    # trace-device reads -d as whole seconds.
    parser.add_argument("--duration", type=int, default=10, help="Capture length in whole seconds.")
    parser.add_argument("--mcp-dir", default=".", help="Directory that holds the session's .mcp.json.")
    parser.add_argument(
        "--executable", help=f"Lens Studio executable for the CLI. Default: the one {LIVE_INSTANCE_RECORD} records."
    )
    parser.add_argument("--project", help="SPECS .esproj to push before the capture. Needs the CLI.")
    parser.add_argument(
        "--connection",
        choices=("auto", "wired", "wireless"),
        help="How the CLI connects to SPECS. trace-device defaults to auto, which connects wirelessly.",
    )
    args = parser.parse_args(argv)
    if not os.path.isabs(args.output) or not args.output.endswith(".pftrace"):
        raise Failure("invalid_args", "--output must be an absolute path ending in .pftrace")
    if not 0 < args.duration <= MAX_DURATION_S:
        raise Failure("invalid_args", f"--duration must be 1 to {MAX_DURATION_S} seconds")
    if args.project and not args.project.endswith(".esproj"):
        raise Failure("invalid_args", "--project must be an .esproj file")
    return args


def verified(path: str) -> dict:
    try:
        size = os.path.getsize(path)
    except OSError:
        raise Failure("no_trace", f"no trace file at {path}")
    if size == 0:
        raise Failure("no_trace", f"the trace file at {path} is empty")
    return {"ok": True, "tracePath": path, "sizeBytes": size}


# ---------------------------------------------------------------- editor
def editor_action(mcp, name: str, args: dict) -> dict:
    """Run one action and return its returnValue, or raise Failure for a transport or tool error."""
    # The client prints a progress line per call; stdout must carry only the result line.
    with contextlib.redirect_stdout(sys.stderr):
        resp = mcp.call("ExecuteEditorCode", {"path": str(ACTIONS_DIR / name), "args": args}, timeout=60)
    if resp is None or resp.get("error"):
        raise Failure("mcp_error", f"{name}: {mcp.log[-1]['error'] if mcp.log else 'no response'}")
    text = mcp.text(resp)
    try:
        envelope = json.loads(text)
    except ValueError:
        raise Failure("mcp_error", f"{name}: {text[:300]}")
    if not isinstance(envelope, dict) or envelope.get("status") != "Execution Succeeded":
        raise Failure("action_failed", f"{name}: {text[:300]}")
    value = envelope.get("returnValue")
    if not isinstance(value, dict):
        raise Failure("action_failed", f"{name}: no result object")
    return value


def action_result(value: dict) -> dict:
    """Map a final capture `result` from an action to the script's result."""
    result = value.get("result")
    if not isinstance(result, dict):
        raise Failure("action_failed", "the capture ended without a result")
    if not result.get("ok"):
        raise Failure("capture_failed", str(result.get("error")))
    return verified(str(result.get("tracePath")))


def connect_editor(mcp_dir: str):
    """Return (client, "") when a Lens Studio editor answers MCP, else (None, why not)."""
    if not (Path(mcp_dir) / ".mcp.json").is_file():
        return None, f"no .mcp.json in {mcp_dir}"
    sys.path.insert(0, str(MCP_CLIENT_DIR))
    try:
        from mcp_client import MCP  # owned by lens-evaluation
    except ImportError as error:
        return None, f"cannot load the lens-evaluation MCP client: {error}"
    try:
        with contextlib.redirect_stdout(sys.stderr):
            mcp = MCP(mcp_dir)
            reply = mcp.initialize()
    # A stale .mcp.json from a closed editor fails here, in any of several ways.
    except Exception as error:
        return None, f"Lens Studio MCP from {mcp_dir} did not answer: {error}"
    if not isinstance(reply, dict) or reply.get("error"):
        detail = reply.get("error") if isinstance(reply, dict) else reply
        return None, f"Lens Studio MCP from {mcp_dir} did not answer: {detail}"
    return mcp, ""


def recorded_executable(mcp_dir: str):
    """Return (path, "") from the executablePath in ls-live-instance.json, else (None, why not)."""
    record = Path(mcp_dir) / LIVE_INSTANCE_RECORD
    try:
        data = json.loads(record.read_text(encoding="utf-8"))
    except FileNotFoundError:
        return None, f"no {LIVE_INSTANCE_RECORD} in {mcp_dir}"
    except (OSError, ValueError) as error:
        return None, f"cannot read {record}: {error}"
    path = data.get("executablePath") if isinstance(data, dict) else None
    if not isinstance(path, str) or not path:
        return None, f"{record} names no executablePath"
    if not os.path.isfile(path):
        raise Failure("executable_not_found", f"the Lens Studio executable that {record} records is not there: {path}")
    return path, ""


def recorded_version(mcp_dir: str):
    """Return (major, minor) from the studioVersion in ls-live-instance.json, else None."""
    try:
        data = json.loads((Path(mcp_dir) / LIVE_INSTANCE_RECORD).read_text(encoding="utf-8"))
    except (OSError, ValueError):
        return None
    version = data.get("studioVersion") if isinstance(data, dict) else None
    if not isinstance(version, str):
        return None
    parts = version.strip().split(".")
    if len(parts) < 2 or not all(part.isdigit() for part in parts[:2]):
        return None
    return int(parts[0]), int(parts[1])


def require_cli_version(mcp_dir: str) -> None:
    """Refuse the recorded executable when ls-live-instance.json records a version before 5.26."""
    version = recorded_version(mcp_dir)
    if version is not None and version < FIRST_CLI_VERSION:
        needed = ".".join(str(part) for part in FIRST_CLI_VERSION)
        found = ".".join(str(part) for part in version)
        raise Failure(
            "unsupported",
            f"the CLI of Lens Studio {found}, which {LIVE_INSTANCE_RECORD} records, has no trace-device command; "
            f"the CLI path needs Lens Studio {needed} or later. Open the project in the Lens Studio editor "
            "and run again without --project.",
        )


def run_editor(args: argparse.Namespace, mcp, stop: StopRequest) -> dict:
    started = editor_action(
        mcp,
        "start-capture.ts",
        {"outputPath": args.output, "durationMs": int(args.duration * 1000), "stateKey": STATE_KEY},
    )
    if not started.get("ok"):
        raise Failure(str(started.get("reason") or "start_failed"), str(started.get("error")))

    if stop.wait(args.duration):
        return action_result(editor_action(mcp, "stop-capture.ts", {"stateKey": STATE_KEY}))

    deadline = time.monotonic() + EDITOR_WRITE_TIMEOUT_S
    while True:
        status = editor_action(mcp, "capture-status.ts", {"stateKey": STATE_KEY})
        if not status.get("ok"):
            raise Failure(str(status.get("reason") or "action_failed"), str(status.get("error")))
        if status.get("phase") == "done":
            return action_result(status)
        if time.monotonic() >= deadline:
            raise Failure("write_timeout", f"the trace was not written {EDITOR_WRITE_TIMEOUT_S}s after the window")
        if stop.wait(POLL_INTERVAL_S):
            return action_result(editor_action(mcp, "stop-capture.ts", {"stateKey": STATE_KEY}))


# ---------------------------------------------------------------- cli
def run_cli(args: argparse.Namespace, stop: StopRequest) -> dict:
    command = [args.executable, "trace-device", "-o", args.output, "-d", str(args.duration)]
    if args.project:
        command += ["-p", args.project]
    if args.connection:
        command += ["--connection", args.connection]
    # Own process group: a terminal Ctrl-C must not reach trace-device as well, because a second
    # signal makes it exit without saving the trace.
    group = {"creationflags": subprocess.CREATE_NEW_PROCESS_GROUP} if os.name == "nt" else {"start_new_session": True}
    try:
        proc = subprocess.Popen(
            command,
            stdin=subprocess.PIPE,
            stdout=subprocess.DEVNULL,
            stderr=subprocess.PIPE,
            text=True,
            **group,
        )
    except OSError as error:
        raise Failure("executable_not_found", f"cannot run {args.executable}: {error}")

    stderr_lines: list[str] = []
    reader = threading.Thread(target=lambda: stderr_lines.extend(proc.stderr), daemon=True)
    reader.start()
    try:
        return finish_cli(args, proc, stderr_lines, stop)
    except Aborted:
        if proc.poll() is None:
            proc.kill()
            proc.wait()
        raise
    finally:
        reader.join(5)
        for stream in (proc.stdin, proc.stderr):
            try:
                stream.close()
            except OSError:
                pass


def finish_cli(args: argparse.Namespace, proc: subprocess.Popen, stderr_lines: list[str], stop: StopRequest) -> dict:
    budget = args.duration + (CLI_PROJECT_SLACK_S if args.project else CLI_SLACK_S)
    deadline = time.monotonic() + budget
    timed_out = False
    while proc.poll() is None:
        if stop.wait(min(0.25, max(0.0, deadline - time.monotonic()))) or time.monotonic() >= deadline:
            timed_out = not stop.requested.is_set()
            break

    if proc.poll() is None:
        # A line on stdin stops trace-device and saves the trace. Send one signal only if that fails.
        try:
            proc.stdin.write("\n")
            proc.stdin.flush()
        except OSError:
            pass
        try:
            proc.wait(CLI_STOP_GRACE_S)
        except subprocess.TimeoutExpired:
            proc.terminate()
            try:
                proc.wait(CLI_STOP_GRACE_S)
            except subprocess.TimeoutExpired:
                proc.kill()
                proc.wait()

    error_text = "".join(stderr_lines).strip()[-2000:]
    if proc.returncode != 0:
        raise Failure("cli_failed", error_text or f"trace-device exited with {proc.returncode}")
    result = verified(args.output)
    if timed_out:
        result["stoppedEarly"] = f"stopped after the {budget:g}s budget"
    return result


def main(argv: list[str]) -> int:
    stop = StopRequest()
    stop.install()
    mode = None
    try:
        args = parse_args(argv)
        mcp, no_editor = connect_editor(args.mcp_dir)
        if mcp and args.project:
            raise Failure(
                "editor_running",
                "--project needs the CLI, but a Lens Studio editor answers MCP. Close the editor or drop --project.",
            )
        if not mcp and not args.executable:
            args.executable, no_record = recorded_executable(args.mcp_dir)
            if not args.executable:
                raise Failure("no_capture_path", f"{no_editor}, {no_record}, and no --executable was given")
            require_cli_version(args.mcp_dir)
        mode = "editor" if mcp else "cli"
        Path(args.output).parent.mkdir(parents=True, exist_ok=True)
        result = run_editor(args, mcp, stop) if mode == "editor" else run_cli(args, stop)
    except Failure as failure:
        result = {"ok": False, "reason": failure.reason, "error": failure.error}
    except Aborted:
        error = "stopped by a second signal before the trace was saved"
        if mode == "editor":
            error += "; the editor may still write it"
        result = {"ok": False, "reason": "aborted", "error": error}
    if mode:
        result["mode"] = mode
    print(json.dumps(result), flush=True)
    return 0 if result["ok"] else 1


if __name__ == "__main__":
    sys.exit(main(sys.argv[1:]))
