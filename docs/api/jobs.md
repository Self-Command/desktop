# Durable jobs table and restart-time long-task status (DEV-127)

Contract for the follow-up named in `docs/api/m5-shares-and-single-user.md` §6 and
`docs/architecture/self-hosted-web.md` §8 Phase 3 / R3: long-running work keeps a row in the `jobs` table, so a
restart leaves an honest record of what was running, why it stopped, and how to retry. Existing V1 behaviour
(`AC-DATA-01/02`, the writer's reset of interrupted lessons) is unchanged; the job record is added beside it.

## 1. Scope and auth boundary

| Route | Credential | Notes |
|---|---|---|
| `GET\|HEAD /api/jobs` | Bearer | New. Every persisted job, newest first. `401` without a session (host gate). |
| `GET\|HEAD /api/jobs/:id` | Bearer | New. One job; `404 job_not_found`. |
| `GET\|HEAD /api/data/jobs`, `GET\|HEAD /api/data/jobs/:id` | Bearer | Existing data-management routes. Now backed by the same table, scoped to `backup` / `restore` / `delete`. |
| `GET\|HEAD /api/data/status` | Bearer | `active_job` is the running data operation (another kind does not answer it). |

All job routes are read-only; writes happen through the existing operation endpoints (`POST /api/data/backup`,
`POST /api/data/restore`, `POST /api/data/delete`, `POST /api/courses/:id/expand`,
`POST /api/nodes/:id/regenerate`, `POST /api/nodes/:id/blocks/:blockId/rewrite`, the folder build in
`POST /api/companion/ask`). No new mutation endpoint exists, so there is no new idempotency surface.

## 2. Data model (schema migration v3, expand only)

```sql
CREATE TABLE IF NOT EXISTS jobs (
  id TEXT PRIMARY KEY,
  kind TEXT NOT NULL,
  state TEXT NOT NULL,
  phase TEXT NOT NULL,
  progress TEXT,        -- JSON JobProgress, null when the work has no measurable progress
  started_at TEXT NOT NULL,
  finished_at TEXT,
  result TEXT,          -- JSON, kept after a restart
  error TEXT,           -- JSON { code, message, hint?, retryable }
  detail TEXT           -- JSON: what the job worked on (ids, title, instruction)
);
CREATE INDEX IF NOT EXISTS jobs_by_started ON jobs (started_at);
CREATE INDEX IF NOT EXISTS jobs_by_state ON jobs (state);
```

- Expand only (new table; nothing existing is altered). The host already takes a
  `backups/pre-migration-v2-*.db` snapshot before migrating.
- **No backfill**: jobs that ran before v3 are not invented from node/block state.
- **Rollback**: stop the host, return to the previous build, put back the pre-migration v2 snapshot (the previous
  build refuses a v3 database with `schema_newer`, as the migration contract says). The snapshot is validated by the
  migration test. Forward fix is always safe: the table is additive and nothing older reads it.
- Retention: `KEEP_JOBS = 50` finished rows (running rows are never trimmed), in the same order the in-memory job
  list used (`started_at DESC, id DESC`). It is enforced by the shared job store whenever a job is saved in a
  finished state, so web jobs and desktop jobs (lesson writing, folder builds) trim in the same place.
- **Reconciliation on open**: when the database opens (`createApi`), any row still `state = 'running'` belonged to
  a process that is gone — a restart, or a backup restored into this instance. It becomes `state = 'failed'` with
  `finished_at` = now, its last `phase` kept, and
  `error = { code: "interrupted", message, hint, retryable: true }`:

| Kind | `message` | `hint` |
|---|---|---|
| `backup` | BiliMind stopped before the backup finished. No backup was saved; start the backup again. | Start the backup again from Settings, under Account. |
| `restore` | BiliMind stopped before the restore finished. Check your courses and notes, then restore the backup again if needed. | Restore the same backup again from Settings, under Account. |
| `delete` | BiliMind stopped before deleting all data finished. Run the delete again; it is safe to repeat. | Run Delete all data again from Settings, under Account. |
| `lesson.generate` | BiliMind stopped before this lesson finished writing. Anything saved before the stop is kept; try again. | Open the lesson and write it again. |
| `lesson.regenerate` | BiliMind stopped before this lesson was regenerated. The lesson kept what it had; try again. | Open the lesson and regenerate it again. |
| `block.rewrite` | BiliMind stopped before this part was rewritten. The lesson kept its previous content; try again. | Open the lesson and rewrite that part again. |
| `folder.build` | BiliMind stopped before the course build finished. Pick the folder again and start the build. | Pick the folder again and build the course. |

## 3. Job shape

```json
{
  "id": "uuid",
  "kind": "lesson.generate",
  "state": "done",
  "phase": "done",
  "progress": null,
  "started_at": "2026-12-25T07:00:00.000Z",
  "finished_at": "2026-12-25T07:00:12.345Z",
  "result": { "node_id": 12, "course_id": 3, "blocks": 4 },
  "error": null,
  "detail": { "course_id": 3, "node_id": 12, "title": "Essere", "instruction": null }
}
```

- `state`: `running` · `ready` (finished backup, kept for download) · `done` · `failed`.
- `progress`: `{ percent, bytes_done, bytes_total, files_done, files_total }` for the data operations (`backup`,
  `restore`, `delete`); `null` for lesson writing, block rewriting and folder builds, which report a `phase` and
  `started_at` instead of an invented percentage. Data-operation progress is written at most every 250 ms; phase
  changes and the final state are written at once.
- `detail` (what to link to, and what a retry needs):

| Kind | `detail` | `result` | Retry |
|---|---|---|---|
| `backup` | `{ include_secrets }` | backup result (`backup_id`, `filename`, `sha256`, `manifest`, …) | `POST /api/data/backup` |
| `restore` | `{ backup_id, source: "backup_id" \| "upload" }` | restore result (`restored_at`, `schema_version`, …) | `POST /api/data/restore` with the same `backup_id` |
| `delete` | `null` | delete result (`deleted`, `kept`, `irreversible`) | `POST /api/data/delete` |
| `lesson.generate` | `{ course_id, node_id, title, instruction }` | `{ node_id, course_id, blocks }` | `POST /api/courses/:course_id/expand { node_ids: [node_id], instruction }` |
| `lesson.regenerate` | `{ course_id, node_id, title, instruction }` | `{ node_id, course_id, blocks }` | `POST /api/nodes/:node_id/regenerate { instruction }` |
| `block.rewrite` | `{ course_id, node_id, block_id, instruction }` | `{ node_id, block_id }` | `POST /api/nodes/:node_id/blocks/:block_id/rewrite { instruction }` |
| `folder.build` | `{ title, origin: "upload" \| "server" \| "desktop" }` | `{ course_id, subject_id }` | pick the folder again and start the build |

- `error` codes for failed jobs: `interrupted` (stopped with the process; always `retryable: true`),
  `generation_failed` (lesson write; `message` is the same reason the lesson shows; `retryable: false` when the
  message says a spending cap must be changed), `rewrite_failed`, `build_failed`, `cancelled` (user stopped the
  folder build), and the existing storage/HTTP codes for data operations.

## 4. Endpoints

### 4.1 `GET /api/jobs`

Query: `kind` (one of the seven kinds) · `state` (`running|ready|done|failed`) · `limit` (integer 1–200, default 50).
Unknown or malformed values answer `422 { "code": "invalid_request", "message", "retryable": false }`. `405` for any
method other than GET/HEAD. The list is bounded by the 50-row retention, newest first, so it has a stable total
order and no cursor.

`200 { "data": Job[] }`

### 4.2 `GET /api/jobs/:id`

`200 { "data": Job }` · `404 { "code": "job_not_found", "message": "That job was not found.", "retryable": false }`

### 4.3 Existing routes

- `GET /api/data/jobs` lists only `backup`, `restore`, `delete` (the settings Account screen contract is unchanged;
  the list now survives a restart).
- `GET /api/data/jobs/:id` answers for those three kinds only; a lesson job id is `404 job_not_found` there and is
  read from `GET /api/jobs/:id`.
- `GET /api/data/status.active_job` is the running data operation (a running lesson job does not answer it). After a
  restart it is `null` because running jobs were reconciled to `failed`.

## 5. Backup, restore and delete

- **Backup** includes the `jobs` table in its consistent database snapshot. The backup's own running row is removed
  from the snapshot before the archive is written, so a backup restored later never reports the backup that
  produced it as interrupted.
- **Restore** migrates a v2 archive (adds the empty `jobs` table), swaps the database, and reconciles: a job that
  was running when the backup was taken reads as `failed` / `interrupted` in the restored instance. The restore job
  itself is written into the restored database as `done` (or `failed`) when it finishes, so the job list after a
  restore is the restored history plus the restore that just ran. Jobs created after the backup are gone.
- **Delete all data** clears the `jobs` table with every other business table; the completed delete job is written
  back as the one remaining record (same as the other tables' `data_deleted_at` marker).
- **In-flight work across delete/restore**: every store has an epoch. Delete-all moves it when the transaction that
  clears every table has committed (a delete that fails before that leaves the epoch — and the tables — as they
  were); a restore closes the old store (which moves it) and opens a new one. Lesson writes, block rewrites and
  folder builds capture the epoch when they start and write nothing once it has moved: no job row, no record, no
  course import. A failed delete with the tables intact therefore strands nothing mid-flight: that work is not
  stale and finishes (or fails) normally, while a delete that fails after the wipe leaves only the delete job.
  Background jobs also only ever *update* their own existing row after the first save — never insert — so
  a job wiped by delete-all (with the deleted lesson's title and instruction in its `detail`) or absent from a
  restored backup cannot be resurrected by work that finishes late.

## 6. Failure modes and recovery

| Failure | Detection | Behaviour / recovery |
|---|---|---|
| Process stops mid-job | Next open finds `state = 'running'` | Row becomes `failed` / `interrupted` with the table in §2; acceptance log records `jobs:interrupt` (`count`, `kinds`). The user retries from the existing operation endpoint |
| Restart mid-lesson write | Same; plus the existing writer reset | Node returns to `stub` (or `ready` when it kept blocks) exactly as before; the job row says what happened and how to retry. Blocks already saved are kept |
| Restart mid-regenerate / rewrite | Same | Node stays `ready` with its previous lesson / block keeps previous payload (`rewrite_error` as before); the job row is `interrupted` |
| Restart mid-folder build | Same | Chat's in-memory build state is gone as before; the job row is `interrupted` and asks for the folder to be picked again |
| Backup fails (disk full, permissions) | Job `failed` with the storage/HTTP code; no `.partial` left | Existing behaviour; the failed row persists and is retryable |
| Database write of a progress tick fails | Swallowed; the in-memory job keeps going | The next tick or the terminal state rewrites the row; a restart falls back to the last written state |
| Restore replaces the database | `jobs.reload()` after the store reopens | In-memory list is reloaded from the restored database with the live restore job kept visible until it finishes |
| Delete wipes the database | `jobs.reload()` after the wipe | In-memory list is the single delete job; stale rows cannot reappear |
| Delete fails with the tables intact (disk, permissions) | Delete job `failed` / `delete_failed`, retryable | The wipe rolled back or never committed, so the store epoch did not move: in-flight lesson writes, rewrites and folder builds finish (or fail) normally instead of sticking; the delete can be retried |
| Delete fails after the wipe committed (later cleanup step) | Delete job `failed` / `delete_failed`, retryable | The epoch moved at commit, so in-flight work is stale and writes nothing into the empty database; only the failed delete row remains |
| Lesson write / folder build finishes after delete-all or restore | Store epoch differs from the one captured at start | Late work writes nothing (no job row, record or import); delete leaves only the delete job, restore keeps only the backup-point history plus the restore job |
| Job table grows past 50 | `KEEP_JOBS` | The shared save path trims finished rows to the 50 newest (running rows kept) on every terminal write, web and desktop alike |
| Migration v3 fails | `MigrationFailedError`, pre-migration v2 snapshot kept | Transaction rolls back; the host refuses to start; the v2 snapshot is the rollback artefact |

Telemetry: the acceptance log gains `kind: "jobs", action: "interrupt", outcome: "ok"` with `count` and `kinds` on
each open that reconciled anything; backup/restore/delete and folder build outcomes are already recorded by the
existing `backup`, `restore`, `data`, `folder` and `ai` events. No new secrets, ids of tokens or content are
logged.

## 7. Not in this slice

- Voice transcription (`/speech/transcribe`) is a synchronous request and image generation
  (`/blocks/:id/illustration`) redraws on the next poll; both endpoints stay as delivered in DEV-123 and are not
  touched here. A finished illustration already persists under `files/illustrations/`.
- A UI restart notice is not part of this slice; it reads `GET /api/jobs?state=failed` (or `GET /api/jobs`) and is
  routed after the design baseline.
