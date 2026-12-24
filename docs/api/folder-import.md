# Folder import API (DEV-95 · AC-CRT-04)

Server-side contract for building a course from a folder on the self-hosted Web host: a browser-uploaded
folder `.zip`, or a directory under the read-only `BILIMIND_IMPORT_ROOT`. The desktop host keeps its native
dialog and process; its `folders/pick` / `folders/build` shapes are unchanged.

All routes live under `/api`, require a Bearer session on the Web host, answer `{ "data": ... }` on success,
and `{ "message", "errors"?, "code"? }` on failure. New errors are `422` with a stable `code`.

## Limits and ignore rules

| Rule | Value |
|---|---|
| Uploaded zip size | ≤ 50 MiB (52,428,800 bytes) |
| Files in the archive | ≤ 500 non-ignored file entries |
| Total archive entries (files + dirs) | ≤ 2,000 |
| Folder depth | ≤ 4 directory levels below the archive root (`a/b/c/d/file.pdf` is depth 4; `a/b/c/d/e/file.pdf` is rejected) |
| Unpacked size | ≤ 200 MiB total, ≤ 64 MiB per file |
| Zip bomb guard | an entry declared > 1 MiB and > 100× its compressed size is rejected; a total declared > 100× compressed when > 8 MiB is rejected; expansion beyond the declared size is rejected while inflating |
| Readable source types | `.pdf .pptx .docx .md .markdown .txt .html .htm` (the engine's `SOURCE_EXTS`) |

Entries that are not extracted (ignored, or not a readable type) are counted in `ignored`:

- any path segment starting with `.` (`.git`, `.DS_Store`, `.vscode`, …), and `__MACOSX/`
- directories `node_modules`, `bilimind-out`, `crew`, `.codebuddy`, `.workbuddy`, `.vscode`, `__pycache__`
- files matching the engine's `SKIP_FILE`: `LICENSE*.(md|txt)`, `STATUS.md`, `~$*`, `Thumbs.db`, `desktop.ini`

Safety checks run on **every** entry before anything is decompressed or written; a single bad entry rejects the
whole archive. Unsafe paths (normalised to `/`): empty segments, `.` or `..` segments, a leading `/`, a drive
letter (`C:`), backslashes, control characters, `: * ? < > | "`, segments ending in a dot or space, Windows
reserved device names (`CON`, `PRN`, `AUX`, `NUL`, `COM1-9`, `LPT1-9`), and duplicate paths (case-insensitive).
Encrypted entries, symbolic links, other special file types, unknown compression methods and ZIP64 archives are
rejected. Extraction never derives a destination from the archive blindly: each path is validated and then
resolved inside `dataDir/imports/<token>/`, preserving the original relative paths.

## 1. `POST /api/companion/folders/upload`

`multipart/form-data`:

- `file` — required; the folder `.zip`
- `title` — optional display name (≤ 120 characters; default: zip file name without `.zip`)

`201 Created`:

```json
{
  "data": {
    "id": "folder:0f4c1d3e-…",
    "title": "week-1-slides",
    "files": 5,
    "ignored": 2,
    "bytes": 1048576,
    "source": "upload"
  }
}
```

- Unpacks into `dataDir/imports/<uuid>/` (pruned after 24 h by later uploads) and registers a folder token.
- Does **not** start a build (see §5). Tokens live in server memory for the life of the process; after a
  restart an old token gets the existing chat message asking for the folder to be picked again.
- `422` error codes (all use `errors.file` with a human-readable message):

| `code` | Meaning |
|---|---|
| `file_required` | no `file` field / not multipart |
| `too_large` | upload over 50 MiB, or unpacked size over the caps |
| `not_zip` | missing/invalid zip signature |
| `corrupt` | damaged archive or size mismatch |
| `encrypted` | password-protected / encrypted entry |
| `path_traversal` | unsafe path (absolute, `..`, drive letter, illegal characters, duplicate) |
| `symlink` | symbolic link entry |
| `unsupported_entry` | other special file type |
| `unsupported_compression` | compression method other than stored/deflate |
| `unsupported_archive` | ZIP64 or another archive feature not supported |
| `too_many_entries` | more than 2,000 archive entries |
| `too_many_files` | more than 500 non-ignored files |
| `too_deep` | a non-ignored entry deeper than 4 directories |
| `duplicate_path` | two entries with the same path (case-insensitive) |
| `zip_bomb` | compression ratio or expansion beyond declared size |
| `empty` | no readable source files after ignore rules |

## 2. `GET /api/companion/folders/server?path=<relative>`

Lists one directory under `BILIMIND_IMPORT_ROOT` (read-only; absolute paths are never returned).

Not configured, or the configured path is not a readable directory:

```json
{ "data": { "available": false, "reason": "BILIMIND_IMPORT_ROOT is not set.", "path": null, "title": null, "files": 0, "dirs": [], "parent": null } }
```

Configured (`path` omitted or empty = root):

```json
{
  "data": {
    "available": true,
    "reason": null,
    "path": "week1",
    "title": "week1",
    "files": 12,
    "dirs": [{ "name": "slides", "path": "week1/slides", "files": 4 }],
    "parent": ""
  }
}
```

- `files`: readable source files recursively under this directory (same ignore rules, depth ≤ 4, counted up to 500).
- `dirs`: immediate child directories, sorted by name; hidden/ignored directories and symlinks are omitted.
- `parent`: parent relative path (`""` for a child of the root, `null` at the root).
- `422` codes: `path_invalid` (malformed or outside the root), `not_found` (inside the root but missing or not a
  directory), `symlink` (the path itself traverses a symbolic link; symlinks inside a listed directory are skipped,
  never followed).
- On a host without `BILIMIND_IMPORT_ROOT` (including desktop), `available: false`.

## 3. `POST /api/companion/folders/pick`

JSON body: `{ "path"?: "<relative path under BILIMIND_IMPORT_ROOT>" }`.

- Web with `BILIMIND_IMPORT_ROOT` unset/unusable: `200 { "data": null }` (unchanged unavailable signal).
- Web configured: `path` defaults to `""` (the root). Validates the path and that the readable scope contains no
  symlinks. `200`:

```json
{ "data": { "id": "folder:…", "title": "week1", "files": 12, "source": "server", "path": "week1" } }
```

- Desktop host: ignores `path`, opens the native dialog; `{ "id", "title", "files", "source": "desktop" }`
  (still never exposes a server path).
- `422` codes: `path_invalid`, `not_found`, `symlink`.

## 4. `GET /api/companion/folders/status`

```json
{ "data": { "running": false, "building": null } }
```

`building` is `{ "id": "folder:…", "title": "week1" }` while a build runs (one at a time). `GET
/api/companion/spending` keeps its existing `building_from_folder` boolean.

## 5. Progress, result, cancel

Unchanged chat pipeline: send `POST /api/companion/ask` with the usual folder attachment:

```json
{ "message": "Get me ready for the final", "scope": "everything", "context": { "kind": "everything" },
  "attachments": [{ "kind": "moodle", "label": "week1", "subject_id": "folder:…" }] }
```

- SSE `status` events carry progress text (`Reading your files…`, `Writing the lessons…`, …).
- SSE `done` carries the answer text and `actions` (`{ "type": "open", "to": "/app/courses/<subject id>" }`);
  the course is also readable at `GET /api/courses/<id>`.
- `DELETE /api/companion/folders/build` cancels the running build (`204`; `404` when nothing runs).
- Rebuilds need the token again; a second concurrent build answers with the existing one-at-a-time message.

### 5.1 What the build writes

- Course/subject/topics/lessons are the existing `importBuilt` rows; the course record gains
  `source_origin: "upload" | "server"` when it came from one of the two web sources.
- One `items` row per ingested readable source file preserves traceability to the original file:

| Field | Value |
|---|---|
| `kind` | `"file"` |
| `subject_id` | the new course's subject |
| `source` | `"import"` |
| `title` | original file basename |
| `source_ref` | `upload:<path inside zip>` or `server:<path relative to BILIMIND_IMPORT_ROOT>` |
| `meta` | `{ path, mime, size, sha256, material_id, original_path, origin, source_name, source_title, source_kind, source_role, pages, words }` |
| `position` | `material_id` |

  The bytes are kept under `dataDir/files/` and download through `GET /api/companion-files/<item id>`.
- Block `source_material_ids` list the 1-based `material_id` of the ingested files each block cites.
- The engine pipeline itself reads at most 80 readable source files per course (`packages/engine/src/course.ts`);
  the upload/browse gate is ≤ 500. A folder with 81–500 readable files uploads and picks, and the build answers
  with the engine's clear "Too many files" message instead of a course.

## 6. Failure modes and telemetry

- The build runs in a forked Node worker (reuses `runPipeline`, egress guard and `BILIMIND_FREE=0` inside the
  worker); cancelling kills that child, and a worker exit before `done` rejects the build with a clear message.
- `BILIMIND_IMPORT_ROOT` is only read: project validation rejects symlinks, and the worker copies sources to
  `dataDir/built/<slug>/` before writing.
- Upload extraction is bounded in memory (one entry at a time, capped while inflating) and cleaned up on error.
- Acceptance log events: `{ kind: "folder", action: "upload" | "pick" | "build" | "cancel", outcome, ... }` with
  counts, byte sizes, stable error codes and course ids only — never source paths, titles or keys.
