---
name: specs-websocket
description: Create real-time WebSocket connections from Specs using the InternetModule. Supports text and binary (Blob) frames. Load when implementing real-time data streaming, custom server communication, live data feeds, or any persistent socket connections.
user-invocable: false
---
<!--
Copyright 2026 Specs Inc.
SPDX-License-Identifier: Apache-2.0
-->

# WebSocket — Real-Time Connections

WebSocket is a Lens Studio engine API on `InternetModule`. The installed
`StudioLib.d.ts` owns its exact members; this skill owns the durable rules.

**Requirements:** add `InternetModule` to the project. Sockets run on device; in
Preview set Device Type Override to Specs. `wss://` is publishable; `ws://`
requires Experimental APIs and is for testing only.

## Related package

For a runnable text-echo client or a sensor-stream (IMU) visualization, run
[`/ensure-package-installed`](../ensure-package-installed/SKILL.md) for `WebSocketExamples` and follow its **Package documentation handoff**
(including its gap procedure); the installed README and the
topics it links own the scripts, prefab, and server references of that version.

For a custom client, write it against the engine API as below.

## Rules

1. Bind `connect()` to `OnStartEvent` and close the socket in `OnDestroyEvent`.
2. Create the socket with `InternetModule.createWebSocket(url)` and set
   `binaryType = 'blob'` before any frame arrives; `'arraybuffer'` is not
   supported.
3. Wire `onopen`, `onmessage`, `onclose`, and `onerror`. In `onmessage`, branch on
   `event.data instanceof Blob` and read binary with `await data.bytes()` or
   `await data.text()`; otherwise treat it as text.
4. Guard every `send()` with `socket?.readyState === WebSocket.OPEN`.
5. Reconnect explicitly: on close, schedule `connect()` with a
   `DelayedCallbackEvent` and a bounded delay. Nothing reconnects automatically.
6. For structured traffic, send `JSON.stringify` envelopes with a `type` field and
   dispatch on it after `JSON.parse`, inside a `try`/`catch`.
7. Do not rely on `extensions`, `protocol`, or `bufferedAmount`, nor on
   `ArrayBuffer`/`Stream` Blob conversions — they are unavailable.

## Verify

Server behavior is not provable in Preview. Verify on Specs on the same network
as the server: confirm `onopen` fires, a sent frame is echoed or acknowledged,
and a server restart triggers your reconnect path.
