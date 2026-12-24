# Third-party integrations backend (DEV-94)

| | |
|---|---|
| Issue | DEV-94 · parent DEV-86 · M4-A defect D-4 |
| Acceptance | AC-SRC-07 (routes/entries), AC-SRC-09 (failures), AC-SRC-10 (state + Sync now), AC-SRC-11 (source + dedupe), AC-SRC-12 (disconnect) |
| Status | Implemented on `main` base; real OAuth (AC-SRC-08 / AC-SRC-13 / AC-HOST-05) stays `unknown` |
| Code | `apps/companion/overlay/shell/src/api/integrations/`, `rows.ts` (`connectionState`), `rules.ts`, `handler.ts`, `apps/web/src/{app,main}.ts` |
| Tests | `apps/companion/test/integrations.test.ts`, `apps/web/test/integrations.test.ts` |

All routes live under `/api`, behind the same session auth as every other companion route. Success is `{ data }`; failures are `{ message, code, retryable, errors? }`. **Upstream auth failures never use 401/403** — the SPA treats 401 as an expired session and redirects to `/login`; they are 502/503 instead.

## Routes

| Method & path | Success | Failures |
|---|---|---|
| `GET /api/companion/imports/classroom` | `200 { data: ClassroomStatus }` | — |
| `POST /api/companion/imports/classroom/connect` | `200 { data: { url } }` when a configured source has a consent URL | `503 not_configured` (+ `required_config`) |
| `POST /api/companion/imports/classroom/sync` | `200 { data: { connection, courses, deadlines, moved } }` | `409 not_connected` · `409 sync_in_progress` · `503 not_configured` · `502/503/504` upstream |
| `POST /api/companion/imports/youtube` | `200 { data: { page, items, created, updated, unchanged } }` | `422 invalid_url / refused` · `404 not_found` · `503 not_configured` · `502/503/504` upstream |
| `GET /api/companion/mcp/connections` | `200 { data: [{ id, name, connected_at }] }` | — |
| `DELETE /api/companion/mcp/connections/:id` | `204` | `404 not_found` |
| `POST /api/companion/connections/:id/sync` (Sync now) | `200 { data: { connection, courses, deadlines, moved } }` | `404` · `409 unsupported / sync_in_progress` · `503 not_configured` (no source, or `kind:'moodle'`) · `502/503/504` upstream |
| `DELETE /api/companion/connections/:id` (existing) | `204`; `classroom` revokes best-effort then removes the row | `404` |

Shapes mirror the exported SPA clients: `ClassroomStatus` (`exported/app/companion/imports/classroom.ts`), YouTube `{ page, items }` (`imports/links.ts`), and MCP `{ id, name, connected_at }` (`settings/Assistants.vue`).

### Sync now dispatch

`POST /api/companion/connections/:id/sync` dispatches on the row's `kind`:

| `kind` | Answer | Row afterwards |
|---|---|---|
| `classroom` | sync; `503 not_configured` when no source is configured | `stopped` on failure, `workingChecked` on success |
| `moodle` | `503 not_configured` — Moodle sign-in is not set up in this build | `status:'error'`, `state:'stopped'`, readable `error` |
| `ics` | `409 unsupported` — refresh a calendar by importing its link again (DEV-89 route) | unchanged |
| `mcp`, `email`, `teams`, `notion` | `409 unsupported` | unchanged |

A concurrent sync for the same row answers `409 sync_in_progress` without calling upstream. `POST /api/companion/imports/classroom/sync` takes the `classroom` path and answers `409 not_connected` when no classroom row exists.

### Error codes

| code | HTTP | retryable | Meaning |
|---|---|---|---|
| `not_configured` | 503 | true | No Classroom source / no `BILIMIND_YOUTUBE_API_KEY` / `kind:'moodle'` on Sync now (the row is marked `stopped` with a readable `error`) |
| `not_connected` | 409 | true | Classroom sync before any connection exists |
| `sync_in_progress` | 409 | true | A sync for that connection is already running (no duplicate upstream calls) |
| `unsupported` | 409 | false | Kind has no sync here (`ics` belongs to the calendar import route; `mcp`/`email`/`teams`/`notion` never sync; `moodle` answers `not_configured`) |
| `invalid_url` | 422 | false | Not a YouTube playlist link, malformed URL, or invalid `subject_id` (carries `errors.subject_id` with message `The selected subject_id is invalid.`) |
| `refused` | 422 | false | Private/loopback/metadata address (SSRF rule) |
| `not_found` | 404 | false | Playlist private/missing; MCP connection or connection row not found |
| `unauthorized` / `auth_failed` / `token_expired` / `forbidden` | 502 | true | Upstream 401/403, bad credentials/API key, expired or revoked token, missing permission |
| `rate_limited` | 503 | true | Upstream 429 or quota |
| `service_unavailable` | 502 | true | Upstream 5xx or unparsable body |
| `network` | 502 | true | Connection failed/reset |
| `timeout` | 504 | true | Upstream took too long |

## Connection state vocabulary

Every wired connection row carries a derived read-only `state`, mapped from the stored `status: 'ok' | 'error' | 'pending'`, `last_synced_at`, `error`, `url`, `kind`:

Rows are evaluated top to bottom and the first match wins. A row with `status:'error'` is always `stopped`, even when `kind:'ics'` and `url:null` (that combination is not reachable through normal flows).

| `state` (matches `integrations.json`) | Condition |
|---|---|
| `stopped` | `status:'error'` (`error` carries the readable reason) — checked first |
| `notSetUp` | `kind:'ics'` with `url:null` and status not `ok` (and not `error`) |
| `waiting` | `status:'pending'` — waiting for the first check |
| `linkMade` | `kind:'ics'`, `status:'ok'`, no `last_synced_at` |
| `workingChecked` | `status:'ok'` with `last_synced_at` |
| `connected` | `status:'ok'`, no `last_synced_at` (not `ics`) |
| `notConnected` | no live row of that kind |

`working` / `checking` are transient UI states while a request is in flight; they are never persisted, so a crash cannot leave a row stuck in "working".

## Classroom

- **No real OAuth client in this build.** The network side is the `ClassroomSource` interface (`connectUrl?`, `listCourses`, `listAssignments`, `revoke?`). Production passes none, so `GET …/classroom` answers `available:false, connected:false, courses:0, last_synced_at:null, error:null`; `connect` and `sync` answer `503 not_configured` with a readable message and `required_config`, and the entry stays retryable. Tests inject a fake source for import, dedupe and every failure category.
- **Mapping:** each class → `subjects { source:'classroom', source_ref:'classroom:course:<id>', source_url }`; each coursework with a due date → `deadlines { source_ref:'classroom:coursework:<id>', confidence:'official', sources:[{ kind:'classroom', confidence:'official', evidence, url }] }`. Coursework without a due date is skipped (documented rule: "every assignment with a due date"). `dueTime` is UTC; without it the due instant is 23:59 UTC and `all_day:true`. `workType` containing `QUIZ`/`QUESTION` maps to `kind:'quiz'`, otherwise `assignment`.
- **Dedupe / updates:** rows are keyed by `source_ref`. A repeat sync updates an existing class's title/code/URL and an existing deadline's title or due time in place; a changed due instant counts in `moved`. `courses` = classes checked, `deadlines` = new deadlines, `moved` = due-time changes. Caps: 200 classes, 5,000 deadlines, 45 s sync timeout.
- **Atomicity:** every upstream call finishes before the single write transaction; a failure part way through writes nothing and leaves earlier imports untouched.
- **Failure handling:** on upstream failure the connection row is set to `status:'error'`, `error:<readable message>`, `last_error_code`, with `last_synced_at` preserved. The row is kept, so the UI shows `stopped` and the entry remains for retry; the next successful sync restores `status:'ok'`, clears `error`, and writes `last_synced_at`.
- **Disconnect:** `DELETE /companion/connections/:id` calls `source.revoke()` best-effort (a revoke failure does not block the local disconnect), removes the connection row, and keeps every imported subject/deadline. Afterwards `GET …/classroom` reports `connected:false` and sync answers `409 not_connected`.

## YouTube

- Accepts the same playlist links as the SPA's `playlistId()`: `youtube.com` / `m.youtube.com` / `music.youtube.com` (with or without `www.`), path `/playlist`, `list` matching `^[\w-]{12,64}$` and not starting with `RD`. Private/loopback/metadata hosts are refused with `422 refused` before any outbound call; other non-YouTube links are `422 invalid_url`.
- Metadata comes from the YouTube Data API v3 through the SSRF-guarded `publicFetch` (DNS checked per hop, GET only, redirects re-checked); the key travels in the `x-goog-api-key` header so it never appears in a URL or log. Up to 4 pages / 200 videos. Without `BILIMIND_YOUTUBE_API_KEY` a valid playlist answers `503 not_configured`.
- Output: one `kind:'page'` item (`source:'import'`, `source_ref:'youtube:playlist:<id>'`, title/channel/description) and one `kind:'link'` child per video in order (`source_ref:'youtube:video:<id>'`, `meta.url` watch URL, `meta.link` with `provider:'YouTube'`, thumbnail and `https://www.youtube-nocookie.com/embed/<id>`). `subject_id` is validated against live subjects; absent means My notes; an invalid or unknown value answers `422 invalid_url` with `retryable:false` and `errors.subject_id`.
- Re-import updates the page and children in place (title, link preview, order), never duplicating. Children whose video is no longer in the playlist upstream are left in place, not deleted: only rows matching a current video `source_ref` are updated or created, and the response `items` lists only the current videos. `created`/`updated`/`unchanged` count this import's new, changed and identical rows. A failure on any page writes nothing.

## MCP connections

- Self-hosted runs no MCP server. `GET /companion/mcp/connections` lists live `connections { kind:'mcp' }` rows (normally `[]`), mapped to `{ id, name: label, connected_at }`; tokens are never returned.
- `DELETE /companion/mcp/connections/:id` removes the record so no standing grant remains; a repeat or unknown id answers `404 { message:"MCP connection not found.", code:"not_found" }`. Imported data is untouched.

## Validation & schema

- `connections.kind` accepts `ics`, `moodle`, `email`, `teams`, `notion`, `classroom`, `mcp` (DEV-94 added the last three). The exported `Connection.kind` (`exported/app/companion/types.ts`) lists `ics`, `moodle`, `email`, `teams`, `notion`, `classroom` but not `mcp`; `exported/` is read-only in this repo, so the server accepts `mcp` for the MCP connections routes and the exported type stays unchanged.
- `subjects.source` and `deadlines.sources[].kind` accept `classroom`.
- No SQLite schema migration: rows are JSON and these are validation rules only.

## Failure-mode note

| What breaks | How it is detected | How it recovers |
|---|---|---|
| Google/YouTube unreachable or slow | AbortSignal timeout (8 s YouTube request, 45 s Classroom sync) → `504 timeout` or `502 network` | Retry Sync now / import again |
| Upstream 5xx | Status mapping → `502 service_unavailable` | Retry |
| Token expired / revoked / bad API key | `502 token_expired` / `auth_failed`; connection row `stopped` | Reconnect (Classroom) or fix `BILIMIND_YOUTUBE_API_KEY` |
| Upstream quota / rate limit | `503 rate_limited` | Retry later |
| Private/loopback target | Host allowlist + `publicFetch` DNS guard + `isPrivateAddress` → `422 refused` | Permanent refusal |
| Overlapping Sync now | In-process per-connection guard → `409 sync_in_progress` | Wait for the first to finish |
| Failure mid-sync | Upstream reads complete before a single write tx → nothing half-written | Earlier data intact; retry |
| No credentials configured | `503 not_configured` + `required_config`, status `available:false` | Operator configures; entry stays |

## Telemetry

`observe` → acceptance log, `kind: 'integrations'`:

- `classroom.connect` — `outcome: ok|blocked|error`, `code?`
- `classroom.sync` / `connections.sync` — `outcome`, `connection_kind`, `code?`, `courses/deadlines/moved?`, `duration_ms`
- `youtube.import` — `outcome: ok|blocked|error`, `code?`, `items/created/updated/unchanged?`, `duration_ms`. Rejected input (bad URL, refused host, missing playlist, invalid `subject_id`) logs `outcome:'blocked'` with its error code (`invalid_url`, `refused`, `not_found`).
- `mcp.disconnect` — `outcome`, `code?`
- `connections.disconnect` — `outcome`, `connection_kind`, `revoked`

No URLs, playlist ids, tokens, API keys, or emails are recorded. Each HTTP request also carries the host's `request_id` in the structured access log.

## Configuration and how to obtain it

Real-account items stay `unknown` in M4-A acceptance (`AC-SRC-08`, `AC-SRC-13`, `AC-HOST-05`).

- **Google Classroom (config names reserved; OAuth client not implemented):** Google Cloud project → enable *Google Classroom API* → OAuth consent screen (External; testing or published) → OAuth client ID (Web application) → authorized redirect URI `<public-origin>/api/companion/imports/classroom/callback` → scopes `classroom.courses.readonly` and `classroom.coursework.me.readonly`. Planned env: `BILIMIND_GOOGLE_CLASSROOM_CLIENT_ID`, `BILIMIND_GOOGLE_CLASSROOM_CLIENT_SECRET` (server-only, never returned), `BILIMIND_GOOGLE_CLASSROOM_REDIRECT_URI`. Requires the Operator's own Google account.
- **YouTube Data API v3 (implemented):** Google Cloud project → enable *YouTube Data API v3* → create an API key restricted to that API → set `BILIMIND_YOUTUBE_API_KEY` on the web host. Without it, playlist links fall back to ordinary links in the SPA; single video links continue to work.
- **Telegram / Gmail (`AC-SRC-13`):** out of scope for DEV-94; needs the Operator's bot token / forwarding mailbox and an M5 backend.
