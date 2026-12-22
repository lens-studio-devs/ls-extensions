---
name: specs-capture-device-trace
description: Record a .pftrace performance trace from a connected SPECS device, through a running Lens Studio editor or the headless Lens Studio CLI. Use when profiling a Lens on SPECS hardware rather than in Preview.
---
<!--
Copyright 2026 Specs Inc.
SPDX-License-Identifier: Apache-2.0
-->

# Capture Device Trace

Record one `.pftrace` from the SPECS device connected to Lens Studio. For Preview panel traces, use `specs-capture-perf-trace`. To analyze the result, use `perfetto-trace-analysis`.

Run `scripts/capture_device_trace.py` with Python 3. Pass `--mcp-dir` with the directory that holds the session's `.mcp.json`. The script uses the editor when it answers MCP there. Otherwise it runs the headless Lens Studio CLI from the `executablePath` that `ls-live-instance.json` in that directory records (see [`lens-studio-router` → Find the Lens Studio executable](../lens-studio-router/references/environment-edge-cases.md#find-the-lens-studio-executable)). Pass `--executable` only when the script returns `no_capture_path` and the user names a Lens Studio executable.

```bash
python3 scripts/capture_device_trace.py --mcp-dir /absolute/project/dir --output /absolute/path/device_trace.pftrace --duration 10
```

The editor captures over the connection it already has. The CLI connects by itself, as `--connection` sets:

- `auto` (the default) or `wireless`: needs the user signed in to Lens Studio with the account paired with the SPECS.
- `wired`: needs the SPECS connected with a USB data cable. No sign-in is needed. Use it when the user says the SPECS is on a cable.

`--project <project.esproj>` needs the CLI. It opens a SPECS project, pushes it to the device, and starts the `--duration` count when the Lens starts. Use it when the Lens is not on the device yet. The trace can miss the first moments of the launch, so do not use `--project` to profile the launch. In all other cases, start the Lens on the device before the capture. The capture does not drive the Lens.

To profile the Lens launch, run the capture without `--project`, in the background, with a `--duration` that covers the wait and the launch. Ask the user to start the Lens on the device several seconds after the capture starts.

The script blocks until the trace is written. With `--project`, this can take up to `--duration` plus 12 minutes. If the shell cannot wait that long, run the script in the background and wait for it to exit. To stop early, send the script one SIGINT or SIGTERM. It stops the capture and keeps the trace. A second signal makes it exit at once with `aborted`, without the trace.

## Result

The script prints one JSON line. `{"ok": true, "tracePath": ..., "sizeBytes": ...}` means the trace is written. `mode` tells whether the `editor` or the `cli` made it. Otherwise read `reason` and report `error`:

- `start_failed`: the editor has no SPECS connected. Ask the user to connect the SPECS in Lens Studio and run the script again.
- `cli_failed` with a message about the connection or the sign-in: ask the user to fix what the message names and run the script again. When the user cannot sign in, ask them to connect the SPECS with a USB data cable and run with `--connection wired`. When a wireless connection times out on macOS, also tell the user that the firewall must allow incoming connections to Lens Studio.
- For both: do not try to diagnose the link yourself.
- `capture_in_progress`: another capture is running, possibly one the user started from the SPECS Monitor panel. Report it and do not stop it.
- `unsupported`: this Lens Studio build cannot capture device traces. When `error` says the CLI has no `trace-device` command, ask the user to open the project in the Lens Studio editor and run again without `--project`.
- `capture_failed`, `no_trace`, `write_timeout`: the capture ran but wrote no trace.
- `no_capture_path`: no editor answers MCP, `ls-live-instance.json` records no executable, and no `--executable` was given. Ask the user to open the project in Lens Studio, or for the Lens Studio executable to use. Do not search the disk.
- `editor_running`: `--project` was given while an editor answers MCP. Ask the user to close the editor, or run without `--project`.
- `mcp_error`, `action_failed`: the editor answered, but the script cannot use Lens Studio MCP.
- `executable_not_found`: the `--executable` path, or the one `ls-live-instance.json` records, does not run. Report the path in `error`.
- `invalid_args`: correct the arguments named in `error`.
- `aborted`: a second stop signal ended the script. Report that no trace was kept.

The editor actions in `actions/` belong to the script. Do not call them directly.
