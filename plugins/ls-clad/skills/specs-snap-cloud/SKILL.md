---
name: specs-snap-cloud
description: "Integrate SPECS with Snap Cloud: select a package, configure the backend, and verify auth, storage, realtime, or media flows."
user-invocable: false
paths: "**/*.ts"
---
<!--
Copyright 2026 Specs Inc.
SPDX-License-Identifier: Apache-2.0
-->

# Snap Cloud — Backend for Specs

Use this skill to choose the Snap Cloud package, set up the backend project,
and verify the integration. Do not use it as an API reference: the installed
packages own their imports, client options, auth calls, component wiring, and
examples.

Load `/lens-api` for generic Lens TypeScript lifecycle and decorators, and
`/scene-construction` for scene hierarchy and `@input`/asset wiring (including
assigning a `SupabaseProject` asset). Route camera capture to `/specs-camera`,
microphone and audio to `/specs-audio`, and raw HTTP to `/specs-internet`. For
colocated shared-object state over Connected Lenses, use `/specs-sync-kit`
instead of Snap Cloud.

## Load-bearing rules

1. **Sign in before every table, storage, function, or realtime call**, and
   check `error` before `data`. Most `401`/`403`/empty results are an
   unauthenticated client or a missing RLS policy.
2. **Never put a service-role key or other admin secret in a Lens.** The Lens
   uses only the project's public token; privileged work runs in an edge
   function that reads secrets from its environment.
3. **Keep the Snap Cloud project in one credentials holder.** Use the
   installed package's credentials component and guard the unassigned case as
   its docs describe; never commit tokens into scripts, prefabs, or docs.
4. **Release realtime channels and subscriptions on destroy.**
5. **Gate remote writes** with the tiers in [Write safety](#write-safety).
6. **Pass `requireAsset` an inline string literal.** Lens Studio discovers required
   assets by scanning literal paths at compile time; a const, array, or computed
   path is not bundled and throws `Cannot find asset` at runtime.

## Select the package

| Need | Package |
|---|---|
| Your own auth, tables/RPC, storage, edge-function calls, realtime | `SupabaseClient` |
| A wired example of one operation (auth + tables, realtime cursor, storage downloads, edge-function image processing, image/video/audio capture + upload or streaming, global leaderboard), plus matching backend SQL, edge-function sources, and web viewers | `SnapCloudExamples` |
| 2–4 remote players in a room-code session with per-player placed origins and synced transforms | `SnapCloudConnected` |
| Publish a Specs recording/photo to users' own social accounts through a self-hosted proxy | `SnapCloudSocialMedia` |

`SupabaseClient` is the library every other package builds on and the
catalog's examples companion for it is `SnapCloudExamples`. When the request
matches one of the listed `SnapCloudExamples` examples (for instance a global
leaderboard), select **both** packages in the plan, ensure `SnapCloudExamples`,
and read that example's docs topic and scripts **before** choosing between
adopting the example and writing new code on `SupabaseClient`; a catalog
description is not grounds to reject an example unread. Record the decision,
the files read and the package in `package_doc_provenance`. When adopting,
copy the example's pattern (client calls, RLS/RPC shape, row instantiation),
not its placeholder inputs. For an operation no example covers, build on
`SupabaseClient` directly.

## Load the installed package contract

Invoke [ensure-package-installed](../ensure-package-installed/SKILL.md) for
the selected Snap Cloud package and follow its **Package documentation handoff** and evidence
contract. Load only topics needed by the selected capability.

## Backend operations: CLI by default

Use the Supabase CLI for Snap Cloud backend setup, inspection, migrations,
function deployment, storage operations and verification. Start this work as
part of the requested integration; do not wait for the user to ask you to use
the CLI. Use `supabase --profile snap …` for remote Snap Cloud commands and
verify the target project before acting. Local-stack commands use the local
project configuration. Follow [Agent-driven project setup](#agent-driven-project-setup)
and the write authorization below. After the relevant authorization, pass
`--yes` to hosted mutations. Use `--output-format json` for parseable output.
`db query` targets the local stack unless `--remote` is present; add
`--read-only` for reads. Keep the CLI current: `projects create --region`
requires CLI 3.1 or newer. Project pause is available through the Snap Cloud
dashboard, not a `projects pause` CLI subcommand.

Install with `brew install supabase/tap/supabase`; run `brew upgrade supabase`
at the start of backend work so version-gated flags are available.

| Operation | CLI |
|---|---|
| List / get projects | `supabase --profile snap projects list` |
| Project URL / anon key | `supabase --profile snap projects api-keys --project-ref <ref>` |
| Pull remote schema | `supabase db pull --linked` |
| New migration file | `supabase migration new <name>` |
| Migration status | `supabase migration list --linked` |
| Diff local vs remote | `supabase db diff --linked` |
| Apply migrations to remote | `supabase db push --project-ref <ref>` |
| Squash migrations | `supabase migration squash --linked` |
| Run SQL (remote read) | `supabase db query "…" --remote --read-only` |
| Generate TS types | `supabase gen types typescript --project-id <ref>` |
| Deploy edge function | `supabase functions deploy <name> --project-ref <ref>` |
| List / download edge functions | `supabase functions list` / `supabase functions download <name>` |
| Function logs | Snap Cloud dashboard → Edge Functions → Logs (no CLI logs command) |
| Function secrets | `supabase secrets set KEY=value --project-ref <ref>` |
| List storage / upload or seed files | `supabase storage ls … --experimental` / `supabase storage cp … --experimental` |
| Table stats | `supabase inspect db table-stats --linked` |
| Local stack | `supabase start` / `supabase status` / `supabase functions serve` / `supabase db reset` |

Mutating commands (`db push`, `functions deploy`, `secrets set`, `storage cp`,
`db reset`) follow the write safety tiers below; inspect the SQL or action, not
just the command name.

An MCP connection is optional. Do not require, discover or configure a Supabase
MCP server for the default workflow, or switch to it merely because it is
available. Use backend MCP tools only when the user explicitly requests them;
then verify their Snap Cloud target, project scope and supported operations.
For operations that interface cannot perform, continue through the CLI.

Keep schema changes in migration files under `supabase/migrations/`. After a
schema change, confirm it landed with `supabase migration list --linked` (and
`db pull` or a read-only query when the shape matters); after an edge-function
change, confirm it is present and active with `supabase functions list`. Report
the result to the user. If an operation is unavailable in the installed CLI, consult its
current help and Snap Cloud documentation for a supported path; report a concrete
blocker rather than requiring an MCP connection.

### Write safety

The tier is decided by what the SQL or action does, not by the tool carrying it.

- **Tier 1 — additive/reversible** (create table/index/column, add RLS policy,
  enable realtime, create bucket, deploy function, insert/upsert rows): before
  the first such write to a remote project in a session, name the target and
  ask: "I'm about to modify project `<name> (<ref>)` directly. Changes to a
  production project can't be easily undone and may affect live users. Confirm
  this is a development/test project — or that you accept the risk — before I
  continue." After confirmation, further Tier-1 writes to the same project
  proceed; re-confirm when the target changes.
- **Tier 2 — destructive** (drop/truncate, drop column, unscoped
  update/delete, `db reset`, deleting objects/buckets/branches, pause/restore
  project): confirm each one individually, stating exactly what will be lost.

## Agent-driven project setup

When an agent builds the Lens, perform backend setup from the terminal without
waiting for a separate setup request. A first login may require the user to
complete browser authentication (`supabase --profile snap login`); project
ambiguity and write authorization follow the rules below and above.

1. Ensure the Supabase CLI is installed and current.
2. Pick the project: use the only one, or the one named for this Lens; if
   ambiguous, ask the user — never pick silently.
3. Generate the credentials asset with
   [`references/scripts/setup-credentials.sh`](references/scripts/setup-credentials.sh)
   (`--project-ref <ref>`). It writes a `.supabaseProject` file into `Assets/`,
   which Lens Studio registers as a `SupabaseProject` asset. Assign that asset to
   the package's credentials holder with `/scene-construction`; if a script loads
   it with `requireAsset`, use an inline literal path as required above. For
   human-driven setup, use Window → Supabase → Import Credentials instead.
4. Write schema as CLI migrations under `supabase/migrations/` and push them
   using the selected Snap Cloud project. Enable RLS on every table and add
   explicit policies for each intended read/write.
5. Generate TS types from the schema into the Lens project when scripts need
   typed rows.

For a local stack (`supabase start`), write a second asset with ProjectId
`local_deployed_project`, the local API URL, and the local anon key from
`supabase status`. Develop against local or a dev project; push to production
only when stable, after the Tier-1 gate.

## Backend guidance

- **Tables:** one migration per change; RLS on by default; scope writes with
  `auth.uid() = user_id`. Put trusted logic (e.g. personal-best score) in a
  `SECURITY DEFINER` RPC instead of granting raw UPDATE.
- **Realtime:** use Broadcast for low-latency transient events (cursors,
  multiplayer poses, streamed frames) and Postgres Changes for durable row
  events. Postgres Changes fire only for tables added to the
  `supabase_realtime` publication.
- **Storage:** create buckets in a migration with policies on
  `storage.objects`; prefix object paths with the user id to match per-user
  policies. A generated public URL does not make a bucket public.
- **Edge functions:** Deno runtime with `jsr:` imports; read secrets with
  `Deno.env.get` after `supabase secrets set`; pass Storage URLs rather than
  bytes in request bodies. Functions have no camera or microphone.
- **Auth providers:** enable providers (e.g. Anonymous) in the Snap Cloud
  dashboard; `supabase config push` is not available for Snap Cloud projects.
- **Limits:** design streaming and upload-heavy features within the Snap Cloud
  usage limits; check the dashboard for current values. Last known: 2 projects,
  50,000 MAU, 500 MB database per project, 5 GB database egress, 500,000 edge
  function invocations, 1 GB storage total, **50 MB** max storage file,
  **200** realtime peak connections, **250 KB** max realtime message, 2 million
  realtime messages per month.

Lens-side media loading and capture use engine APIs (`RemoteMediaModule`,
`InternetModule`, `CameraModule`, microphone providers). Read their installed
`.d.ts` and the routed skills; use the `SnapCloudExamples` media topic for the
capture → upload and streaming patterns.

## Backend troubleshooting

| Symptom | Cause | Fix |
|---|---|---|
| CRUD or function calls fail with 401/403, or writes silently do nothing | User not signed in (most common) | Check sign-in first, then inspect the table's schema and RLS with a read-only query |
| Query returns empty or 401 | RLS policy missing | Add the INSERT/SELECT policies in a migration |
| Storage download fails (401/403) | Bucket policy missing | Add an authenticated-user SELECT policy on `storage.objects`, or make the bucket public |
| `postgres_changes` never fire | Table not in the `supabase_realtime` publication | Add it in a migration, or enable "Broadcast changes on this table" in the Table Editor |
| `projects create` fails with `invalid argument … for "--region" flag: must be one of [ ]` | CLI older than 3.1 (not a permissions problem) | `brew upgrade supabase` |
| Quota error says "delete, pause or upgrade" but there is no pause command | The CLI has no `projects pause` | Pause in the Snap Cloud dashboard (project settings); delete only with the user's Tier-2 confirmation |

Client-side errors (auth retry, realtime timeouts, upload encoding) are package
behavior: use the installed package's troubleshooting topic.

## Verify

1. Run a real type-check against the installed package imports.
2. In Preview with no project assigned, the credentials guard prints instead of
   throwing.
3. With a test project: sign-in returns a user, then one table query, one
   storage round trip, and one function call return `error === null`; a
   realtime channel reaches `SUBSCRIBED` and receives a broadcast.
4. Confirm backend changes landed (see above) and RLS denies another user's rows.
5. Repeat auth, network loss, and teardown on a paired device; follow the
   installed package's verification steps for anything device-only.

If behavior differs from the installed docs, report the package version and the
observed mismatch as a documentation gap.

Use the installer’s evidence contract for `package_doc_provenance`.
