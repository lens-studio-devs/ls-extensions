---
name: specs-ai-remote-service
description: Integrate AI APIs (Gemini Live, OpenAI Realtime, GPT Image / Gemini image generation, Snap3D) using the Remote Service Gateway (RSG) package in Specs. Load when implementing AI chat, voice, vision, image generation, or function calling features.
user-invocable: false
---
<!--
Copyright 2026 Specs Inc.
SPDX-License-Identifier: Apache-2.0
-->

# AI Integration via Remote Service Gateway (RSG)

Use this skill to choose and set up the Remote Service Gateway for an AI
feature. Do not use it as an API reference: modules, request types, model
strings, message shapes, sample rates, and examples live in the installed
package docs.

Load `/lens-api` for generic Lens TypeScript lifecycle and events,
`/scene-construction` for scene hierarchy and wiring, and `/specs-build-ui` for
any panel, button, or image display. Route a complete experience through
`/lens-studio-router`.

## Select the capability

Use RSG for OpenAI (chat, image generation/editing, speech, realtime voice),
Gemini (text, vision, live voice), Imagen, Lyria, and Snap3D. The gateway
handles authentication; never put provider API keys in Lens scripts.

Route elsewhere:

- speech-to-text input (voice → transcript → model) → `/specs-asr`; feed its
  final transcript into the RSG call;
- camera frames for vision → `/specs-camera` (and `/specs-depth` to map
  returned pixels back to world space);
- microphone and playback configuration → `/specs-audio`;
- ordinary HTTP or a provider RSG does not serve → `/specs-internet`;
- a custom WebSocket server → `/specs-websocket` (RSG realtime sessions manage
  their own sockets);
- generated assets authored at build time, not at runtime → `/build-image`,
  `/build-music`, `/build-mesh`.

## Load-bearing rules (re-confirm before you build)

1. **Never guess a model string.** Use only the model strings in the installed
   package's examples and API-status topic. The package cannot confirm a model
   is still served; when a call returns "model not found", report the model and
   the installed version instead of cycling through remembered IDs.
2. **One credentials component, tokens for all three providers.** Keep exactly
   one `RemoteServiceGatewayCredentials` component in the scene, above every
   calling script, and set the Snap, OpenAI, and Google tokens together. Never
   print, return, or commit real tokens.
3. **Call services after the credentials component has awoken** — from a
   handler or after `OnStartEvent`, never from `onAwake`. Follow the installed
   lifecycle topic for exact ordering.
4. **Keep the package folder layout intact.** Never move or copy package
   scripts or their service assets into `Assets/`; import them from the
   installed package with the prefix its README names.
5. **Catch every call and validate optional output.** Every request rejects
   without a valid token, and a provider may return no candidate, image, or
   mesh.
6. **Own realtime cleanup.** Stop the microphone and close the session when the
   flow ends or the user switches providers. Hiding UI releases nothing.
7. **Never instantiate a Snap3D mesh with a `null` or `undefined` material.**
   The native glTF loader crashes the editor; pass a real `Material` every time.

## Load the installed package contract

Invoke [ensure-package-installed](../ensure-package-installed/SKILL.md) for
`RemoteServiceGateway` and follow its **Package documentation handoff** and evidence
contract. Load only topics needed by the selected capability.

## Set up the scene and tokens

Use only these path-backed actions; never copy their bodies into inline `code`.

1. **Requirements.** Run the idempotent bootstrap. It reuses an imported
   `Requirements` hierarchy and any existing `RemoteServiceGatewayCredentials`
   component, then creates only the missing credentials, microphone, and
   audio-output objects with `Websocket requirements` disabled:

   ```text
   ExecuteEditorCode
     path: <absolute path to this skill>/actions/bootstrap-requirements.ts
   ```

   - `REQUIREMENTS_READY`: continue. `existingCredentials` names the reused
     object when the bootstrap created nothing.
   - `DUPLICATE_CREDENTIALS`: stop and report `credentialsHolders`; each copy's
     `onAwake` overwrites the other's tokens, so the user keeps exactly one.
   - `ACTION_REQUIRED`: install the package (missing asset names are listed).

2. **Tokens.** Skip this step when the caller passed `is_authorized: false` or
   `unknown`, and tell the user to sign in and re-run token generation. With no
   `is_authorized`, run the token action with no args; it checks sign-in itself
   before any request or scene write:

   ```text
   ExecuteEditorCode
     path: <absolute path to this skill>/actions/generate-and-assign-tokens.ts
   ```

   - `TOKENS_ASSIGNED`: tell the user to save the project. Tokens expire; on
     later auth errors, run the action again and save.
   - Permission denied on the first attempt: retry once after the user approves.
   - `ACTION_REQUIRED` with `reason: not_signed_in`: keep the installed and
     wired components, skip token assignment, continue the build, and tell the
     user to sign in and re-run token generation.
   - Any other `ACTION_REQUIRED`: relay the action's instruction (Window → Remote Service
     Gateway Token → Generate, then fill the three credentials fields and save).
     Do not claim the credentials are wired.

3. **Realtime wiring.** For a realtime assistant component that exposes the
   package examples' `websocketRequirementsObj`, `microphoneRecorder`, and
   `dynamicAudioOutput` inputs, pass object names only:

   ```text
   ExecuteEditorCode
     path: <absolute path to this skill>/actions/wire-realtime-assistants.ts
     args:
       credentialsObjectName: "<credentials SceneObject name>"
       websocketRequirementsObjectName: "Websocket requirements"
       microphoneObjectName: "MicrophoneRecorder"
       dynamicAudioOutputObjectName: "DynamicAudioOutput"
       geminiAssistantObjectName: "<Gemini assistant SceneObject>"   # one or both
       openAIAssistantObjectName: "<OpenAI assistant SceneObject>"
   ```

   It validates every name before mutating and returns `RSG_INPUTS_WIRED`.

Every script you write must be attached to a SceneObject in the saved scene;
a `.ts` file in `Assets/` that no ScriptComponent uses never runs.

## Design the AI interaction

- **Voice input is hold-to-talk.** Start on press, stop on release; show the
  live partial transcript and a status line (listening / processing / error
  code verbatim). `/specs-asr` owns the transcription contract.
- **Stream progress for slow generations.** Image and Snap3D requests can take
  tens of seconds; show a spinner or staged status ("preview ready", "refining")
  so the user does not assume a freeze.
- **Place generated content in view.** Spawn meshes and images about 1 m in
  front of the user, slightly above eye level, at a scale that reads as an
  object rather than a thumbnail. Set the parent pose before the first mesh
  arrives.
- **Realtime voice:** run one session at a time, register session listeners
  once per session (not per press), stream the microphone only after the
  installed example's session-ready signal, implement barge-in by clearing
  queued output when the user interrupts, and branch turn-ending by provider as
  the installed examples do.
- **Function calling:** answer every function call promptly through the
  session; an unanswered call stalls the conversation.
- **Guard connectivity.** Show a warning when the device is offline (engine
  connectivity API: `/specs-internet`).
- **Start from the package's own examples.** RemoteServiceGateway ships working
  examples for each service (realtime voice, chat, image generation, 3D
  generation, music). Run the installer's handoff with `source: true` and
  `match: "Examples"` to list them, read the one that fits, and adapt it; take
  package APIs and model strings from the installed package, never from memory.

## Verify

1. Run a real TypeScript recompile and fix every error, including unresolved
   package imports. If the recompiler reports "no TypeScript files in project"
   right after a write, save the project through `ExecuteEditorCode` and retry
   twice before reporting failure.
2. Confirm every script is attached in the saved scene and its lifecycle logs
   fire.
3. Log each transition of a realtime flow (pressed, connected, session ready,
   microphone started, first audio chunk, first reply, interrupted, closed) so a
   silent failure can be localized.
4. Preview calls need a signed-in Lens Studio account and valid tokens; treat
   an offline Preview as layout-only evidence. Test microphone streaming and
   realtime voice on a paired device and say so in the report.
5. Exercise the error path (missing token, no internet) and confirm the user
   sees a readable message.

Append this evidence to the build handoff or final report. Use `unknown` or
`false` when a tool result did not establish a value.

Use the installer’s evidence contract for `package_doc_provenance`.
