---
name: specs-push-to-device
description: Push (send) the Lens open in a running Lens Studio editor to the connected SPECS device and return the Lens's on-device log lines. Use when the user wants to run or test the Lens on their SPECS rather than in Preview.
---
<!--
Copyright 2026 Specs Inc.
SPDX-License-Identifier: Apache-2.0
-->

# Push to Device

Push the open project to the SPECS connected to Lens Studio. Do not click Lens Studio's Send button, and do not script the GUI.

Call Lens Studio MCP `ExecuteEditorCode` once with the absolute path of [actions/push.ts](actions/push.ts):

```json
{"path": "<skill dir>/actions/push.ts", "args": {}, "timeoutMs": 300000}
```

When no SPECS is connected, the action connects one first. Lens Studio's SPECS Connection preference picks wired or wireless; the action does not change it. The call blocks until the push ends, which can take minutes for a large Lens over Wi-Fi.

## Result

The call's `returnValue` follows [push-result.schema.json](schemas/push-result.schema.json). `ok: true` means Lens Studio sent the Lens. `lensLogs` holds the Lens's own log lines from its first seconds on the device; empty `lensId` means the Lens has not started yet. `lensLogsError` means the logs could not be read; the Lens was still sent.

Otherwise read `reason` and report `error`:

- `not_signed_in`: ask the user to sign in to Lens Studio with the account paired with the SPECS, or to connect the SPECS with a USB data cable with SPECS Connection set to Wired Only.
- `connect_failed`, `connect_timeout`: the SPECS did not connect. Report `error`, which carries Lens Studio's reason or its last connection warnings. Do not diagnose the link yourself.
- `push_failed`: fix the project errors `error` names, or wait for the other push it names to end, then push again.
- `not_specs_project`: use `lens-studio-router` to set the target platform to Spectacles.
- `unsupported`: this Lens Studio build has no SPECS push Editor API. Ask the user to update Lens Studio.
- `action_failed`: the SPECS push Editor API threw an error.
- `no_result`: Lens Studio ran the push but its log shows no outcome. Check the SPECS before you push again.

When `ExecuteEditorCode` itself fails or times out, a push may still be running. Wait for Lens Studio to finish it before you push again.
