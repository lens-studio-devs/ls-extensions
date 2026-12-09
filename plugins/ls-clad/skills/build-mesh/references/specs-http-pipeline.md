<!--
Copyright 2026 Specs Inc.
SPDX-License-Identifier: Apache-2.0
-->

# SPECS text-to-3D: HTTP pipeline

Run this on a direct `/build-mesh` SPECS run. Skip it for `async_stage=finalize_collected` (the job service already collected the GLB). Tools: `tools/text-to-3d-request.ts`, `tools/download-glb.js`. After the download, continue with `SKILL.md`'s **Post-processing (SPECS output)**.

The SPECS text-to-3D inference API, driven through `ExecuteEditorCode` + authorized HTTP — the credential comes from the signed-in Lens Studio session, so there is **no API key** to handle. Async: **create → poll → download → analyze**. Request/response schema, status values, errors, and quality tiers: [text-to-3d-api.md](text-to-3d-api.md).

**Create.** Execute the pinned script by absolute path with this explicit shape, which requires `method`, `requestPath`, and a `body`:

```text
ExecuteEditorCode({
  path: "<absolute skill-dir>/tools/text-to-3d-request.ts",
  args: {
    method: "POST",
    requestPath: "/v1/generations",
    body: { prompt: "…" }
  }
})
```

`body` holds `prompt`, plus the knobs the caller passed (see `SKILL.md`'s **SPECS text-to-3D** section). Do **not** hand-roll a shortened request: the pinned body carries the auth classification and `unknown`-typed HTTP response handling required by the Editor API.

- **Result:** `OK` → keep `data.job_id`. `ACTION_REQUIRED` → apply the **Signed out** rule in `SKILL.md`'s Backend menu, branching on the result's `reason` for `backend_reason`: `not_signed_in` / `no_auth_interface` / 401 → `signed_out`; `forbidden` / 403 → `no_api_access` (the account is signed in but lacks inference-API access; do not tell the user to sign in again). `FAILED` → retry once if `retryable`, else handle per `SKILL.md`'s **On failure**.
- **Don't hand-roll a sign-in probe.** `findInterface` by string name throws `InternalError: Object with 'interfaceId' expected`, and `require(...)` fails strict-TS in `ExecuteEditorCode` (`TS2591` — use `await import(...)`). The create result IS the authoritative auth signal; `text-to-3d-request.ts` already checks auth correctly.

**Poll** (no streaming endpoint exists). Re-run the pinned script with a fresh invocation object; a GET still supplies the required ordinary empty body:

```text
ExecuteEditorCode({
  path: "<absolute skill-dir>/tools/text-to-3d-request.ts",
  args: { method: "GET", requestPath: "/v1/generations/<job_id>", body: {} }
})
```

Read `data.status` and `data.progress.overall_percent`. **Wait ~30 s after the create before the first poll** — asset generation reliably takes at least 30 s, so earlier GETs just burn turns. Then poll every ~5 s with short `sleep`s only (long foreground sleeps are blocked by the harness), never a background poll-loop inside `ExecuteEditorCode` (it fails strict-TS compile), and interleave other independent work between polls. To poll several jobs in one call, type the response as `any` (as `text-to-3d-request.ts` does) — a bare `response.statusCode` on the editor's `unknown` type fails `TS2339`.

- `succeeded` → `data.asset_url` is set → download.
- `failed` / `canceled` → classify `data.error_message` per the reference's Errors tables (most first-attempt failures are transient infra, not terminal): bad prompt → re-create with a tightened `prompt` / `negative_prompt`; transient server (dev-queue flush; 5xx) → re-create once on SPECS; these commonly succeed on the retry. Still failing → handle per `SKILL.md`'s **On failure**.
- **Long queue under load — wait up to ~5 min, then ASK; do NOT auto-fail.** Under high load SPECS queues requests, so a job sitting at `queued`/0% or pinned at a fixed `overall_percent` for minutes is expected backlog, not a failure — it never trips `failed` and usually still completes. Keep polling (the 30 s first-poll delay + 5 s cadence above) up to a **~5 min/job ceiling**. If it has not `succeeded` by ~5 min, do NOT silently time out or switch backends: **ask the user whether to keep waiting** (`AskUserQuestion`; if running as a sub-agent that can't prompt the user, surface the still-pending job and the keep-waiting question to the caller rather than deciding silently). User says continue → poll another ~5 min and ask again if still pending; user says stop → `status: SPECS_TIMEOUT`, announce it, then retry next turn or switch backend for that mesh — announced, never silent. A job whose `overall_percent` is actively climbing keeps waiting without prompting.

**Download.** Fetch the asset **only** with the node script — it writes the bytes straight to the path with no UI and no prompts:

```bash
node <skill-tools-dir>/download-glb.js --url "<data.asset_url>" --out Assets/GeneratedMeshes/<Name>.glb
```

**Never** `open` the `asset_url`, open it in a browser, or import it through an interactive Lens Studio file picker — those pop a macOS *Save* dialog. If `download-glb.js` reports HTTP 401/403 or the signed `asset_url` has expired (it lasts ~1 h), re-poll `GET /v1/generations/<job_id>` for a fresh `asset_url`, then re-download.

**Analyze.** Run `SKILL.md`'s **Post-processing (SPECS output)** with `backend: specs`. On a `suspect` shape or a fragment, regenerate — re-issue the create with a refined `prompt` / `negative_prompt` (name the missing parts, or discourage the flat/disc result via `negative_prompt`), max 2 regen retries.
