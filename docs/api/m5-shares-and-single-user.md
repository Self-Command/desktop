# M5 server B — read-only shares, course logo, single-user surfaces (DEV-124)

Contract for the M5 Wave 1 backend slice: read-only share links, the public share page data, course logo
upload/read, and the single-user surface state. Notification read (`POST /api/notifications/:id/read`) was
delivered in M4 (`docs/product/reminders-notifications.md` §6, `apps/web/test/reminders-notifications.test.ts`
AC-R-08) and is unchanged.

## 1. Auth boundary

| Route | Credential | Notes |
|---|---|---|
| `POST /api/companion/subjects/:id/share`, `GET /api/companion/shares/:id`, `POST /api/companion/shares/:id/code`, `DELETE /api/companion/shares/:id`, `POST /api/companion/shares/*` (join / leave / items / cards), `POST /api/companion/subjects/:id/logo`, `GET /api/companion/single-user`, `POST /api/billing/topup` | Bearer | 401 without a session (host gate) |
| `GET\|HEAD /api/companion-logos/:id28` | Bearer **or** session cookie | `<img>` cannot send Authorization; joins the existing read-only `MEDIA_PATH` exception (GET/HEAD only) |
| `GET\|HEAD /api/public/shares/:code`, `/api/public/shares/:code/logo`, `/api/public/shares/:code/files/:itemId` | No Bearer; the 32-character token in the path is the credential | GET/HEAD only; other methods 405; unauthenticated access to any other `/api/*` is still 401 |

Bearer-less public routes:

- Token = 24 random bytes base64url (32 characters, 192 bits), not enumerable. Lookups are by token only; the
  public payload carries no `share_id` / `subject_id` or other internal ids.
- Default **30 days**; `expires_in_days` (integer 1–365; `null` = never) can be set on create and rotation.
  Expired, revoked or deleted-course links all answer **404 `{ "message": "Not found." }`** — no oracle.
- `DELETE` (revoke) and `POST .../code` (rotate) take effect immediately: the old code stops working at once.
- **Rate limit** (web host, per client IP; `X-Forwarded-For` first hop when `trustProxy` is on): 60 requests /
  60 s; 10 invalid-token 404s / 5 min locks that client for 5 min; 100 invalid tokens / 5 min globally locks for
  60 s. A refused request answers `429` with `retry-after` and `{ "message", "retry_after" }` (same shape as the
  login limiter). Only a dead or unknown token (token / expired / revoked / deleted course) counts as an
  invalid-token 404; a valid link's missing file or logo 404 answers the same body but does not consume the
  budget. Only public share paths are limited; authenticated routes and sign-in are untouched.
- Tokens never reach a log: access logs, the API error log (`console.error` + stack), storage error telemetry and
  the acceptance log all pass paths through `redactSecretPath`, so `/api/public/shares/<code>`,
  `/api/companion/shares/join/<code>` and `/api/companion/feed/<token>.ics` become `<redacted>` wherever they are
  written. The host's `observe` wrapper also redacts any `path` field on an event as a second line of defence.
- Public responses: `cache-control: no-store`, `x-content-type-options: nosniff`,
  `referrer-policy: no-referrer` — including 405 and 429 answers.
- Public file reads are scoped to the share's own course: an item id from another course, or a non-file row, is
  404.
- Share link shape: `<origin>/shared/<code>`. `overlay/shared/pages.ts` restores `/shared` and `/join` as public
  entries (`auth.global.ts` already admits `/shared/*` and `/join/*` by prefix).

## 2. Data model (schema migration v2, expand only)

```sql
CREATE TABLE IF NOT EXISTS course_shares (
  id TEXT PRIMARY KEY,
  subject_id TEXT NOT NULL,
  code TEXT NOT NULL UNIQUE,
  created_at TEXT NOT NULL,
  expires_at TEXT,
  rotated_at TEXT,
  revoked_at TEXT
);
CREATE INDEX IF NOT EXISTS course_shares_by_subject ON course_shares (subject_id);
CREATE UNIQUE INDEX IF NOT EXISTS course_shares_one_live ON course_shares (subject_id) WHERE revoked_at IS NULL;
```

- Expand only (new table). The host already takes a `backups/pre-migration-v1-*.db` snapshot before migrating.
- Rollback: stop the host, return to the previous build, restore the pre-migration snapshot (the previous build
  refuses a v2 database with `schema_newer`, as the migration contract says).
- One live (unrevoked) share per course, enforced by the partial unique index. An active share is returned as-is;
  an expired row is revoked before a new one is made.
- Codes are stored in the instance database (like the calendar feed token in `meta`), so a backup made while a
  link is active contains its code; revoke before handing a backup to someone else.
- Creating a share writes `subjects.share_id = share.id`; revoking (or reading an expired share as the owner)
  clears it. Course deletion ends public access because the subject row is no longer live.

## 3. Endpoints

Envelopes follow the existing handler: success `{ "data": ... }`; errors `{ "code"?, "message", "errors"? }`.

### 3.1 Owner share links (Bearer)

`POST /api/companion/subjects/:subjectId/share` — optional body `{ "expires_in_days": 30 }`
→ 200 `{ "data": CourseShareView }`; 404 course not found; 422 invalid expiry (validated before the idempotent
return, so a bad `expires_in_days` is 422 even when a link already exists).

```json
{
  "id": "uuid", "code": "<32 chars>", "url": "https://host/shared/<code>",
  "title": "Psychology 101", "subject_id": "uuid", "role": "owner",
  "members_count": 1, "limit": null, "friends": false,
  "members": [{ "name": "Ada", "initials": "A", "hue": 0, "you": true, "role": "owner", "progress": null }],
  "feed": [], "class": null,
  "read_only": true, "single_user": true,
  "created_at": "2026-12-25T05:30:00+00:00", "expires_at": "2027-01-24T05:30:00+00:00"
}
```

Single-user semantics: `members` holds only the owner; `feed` is empty; `class` is `null`; `members_count` is 1.
No members, progress or statistics are fabricated.

- `GET /api/companion/shares/:id` → 200 view; unknown / deleted course 404; revoked 410 `{ "code": "share_revoked" }`;
  expired 410 `{ "code": "share_expired" }` and the server clears `subjects.share_id`.
- `POST /api/companion/shares/:id/code` (optional `expires_in_days`) → 200 new view with a new code, old code
  dead, expiry reset. Revoked → 410; unknown → 404.
- `DELETE /api/companion/shares/:id` → 204 (idempotent); public link dead; `subjects.share_id` cleared.
- Multi-user actions are refused with `403 { "code": "single_user", "message": ... }` and write nothing; a
  deleted course answers 404 like every other owner route:
  - `POST /api/companion/shares/join/:code` — active code → 403 (read-only link, no class to join); unknown,
    inactive or deleted course → 404.
  - `DELETE /api/companion/shares/:id/membership` → 403 (owner is the only member); unknown / deleted course 404.
  - `POST /api/companion/shares/:id/items` (`{ item_id }`) → 403; `POST /api/companion/shares/:id/cards`
    (`{ card_ids, label? }`) → 403; unknown / deleted course 404; revoked/expired 410.

### 3.2 Public read-only share (no Bearer)

`GET|HEAD /api/public/shares/:code` → 200 `{ "data": ShareCard & { read_only, expires_at, logo_url, course } }`.
The top level stays the `ShareCard` shape `apps/companion/exported/app/companion/shares.ts` already reads, so
`publicShareCard()` keeps working; extra keys are additive.

```json
{
  "code": "<32 chars>", "title": "Psychology 101", "course_code": "PSY101",
  "color": "c8", "by": "Ada",
  "topics": 3, "files": 2, "dates": 1, "members": 1,
  "url": "https://host/shared/<code>", "read_only": true,
  "expires_at": "2027-01-24T05:30:00+00:00",
  "logo_url": "https://host/api/public/shares/<code>/logo",
  "course": {
    "title": "Psychology 101", "code": "PSY101", "color": "c8",
    "icon": "brain | 🐝 | img:<28hex> | null", "lecturer": null, "format": "weeks",
    "updated_at": "2026-12-25T05:30:00+00:00",
    "topics": [{
      "id": "uuid", "parent_id": null, "title": "Week 1 · Memory", "summary": "How memory works", "position": 0,
      "lessons": [{
        "id": 12, "key": "week_1_memory_a1b2c3d4e5f6", "title": "Week 1 · Memory", "summary": "How memory works",
        "status": "ready", "position": 0,
        "blocks": [{ "id": 4, "node_id": 12, "position": 0, "type": "explainer", "type_label": "Explainer", "payload": {} }],
        "assessments": [{ "id": 7, "node_id": 12, "block_id": 4, "kind": "mcq", "prompt": "...", "options": [{"id": "0", "text": "..."}], "rubric": null, "max_score": 10, "pass_score": 7, "position": 0 }]
      }]
    }],
    "deadlines": [{ "id": "uuid", "title": "Quiz 1", "kind": "quiz", "due_at": "2026-12-30T09:00:00+00:00", "weight_pct": 20, "status": "upcoming" }],
    "sessions": [{ "id": "uuid", "title": "Lecture 1", "starts_at": "2026-12-26T09:00:00+00:00", "ends_at": "2026-12-26T10:30:00+00:00", "location": "Room 4", "cancelled": false }],
    "materials": [{ "id": "uuid", "title": "slides.pdf", "kind": "file", "mime": "application/pdf", "size": 12345, "created_at": "2026-12-25T05:00:00+00:00", "url": "/api/public/shares/<code>/files/<itemId>" }]
  }
}
```

- Read live on every request (a view, not a snapshot). Only the shared course is returned: its topics, its
  lessons (blocks are scrubbed of answer keys by `blockWire`; assessments use `publicAssessmentWire` with **no
  attempts, scores or answer keys**), its uncancelled deadlines, its sessions and its uploaded files' metadata.
  No other course, notes/board bodies, flashcards, chats, grades or preferences.
- `logo_url` is set only when the course icon is `img:<28 hex>`; `files` counts uploaded items, `dates` counts
  uncancelled deadlines, `members` is 1.
- `GET|HEAD /api/public/shares/:code/logo` → the course logo bytes (png/jpeg/webp); 404 otherwise.
- `GET|HEAD /api/public/shares/:code/files/:itemId` → that course's uploaded file (`serveFile` semantics,
  Range supported); 404 for another course's item or a non-file row.

### 3.3 Course logo

`POST /api/companion/subjects/:subjectId/logo` (Bearer, `multipart/form-data`, field `file`)

- PNG, JPEG or WebP only, judged by bytes (`sniff`; SVG/GIF/other refused), at most 2 MiB; 422
  `{ "message", "errors": { "file": [...] } }` otherwise; unknown course 404.
- 200 `{ "data": Subject }` with `icon = "img:<28 hex>"`; stored at `data/files/logo-<28hex>.<ext>` (backup,
  restore and delete-all already cover `files/`). A replaced logo's file is removed when no live course uses it.
- `GET|HEAD /api/companion-logos/:id28` (Bearer or session cookie) → the image when a live course's `icon` is
  `img:<id>`; otherwise 404. `content-type` from the stored extension; `cache-control: private, max-age=300`.

### 3.4 Single-user surface data (Bearer)

`GET /api/companion/single-user` → 200 `{ "data": ... }`:

```json
{
  "single_user": true,
  "user": { "id": 1, "name": "Ada", "email": "", "locale": "en", "avatar_url": null },
  "organization": { "id": 1, "name": "This computer", "type": "individual", "role": "owner", "is_owner": true, "is_current": true, "plan": "local", "members_count": 1 },
  "subscription": { "status": "active", "plan": "local", "plan_label": "Local", "interval": null, "is_active": true },
  "team": { "members": [{ "name": "Ada", "email": "", "role": "owner", "you": true, "initials": "A" }], "members_count": 1, "invites": [], "invite_enabled": false },
  "classes": [],
  "institutions": [],
  "billing": { "enabled": false, "plan": "local", "orders": [], "invoices": [], "credits": 0, "packs": [], "currency": null },
  "capabilities": { "invite": false, "join_share": false, "collaborate": false, "purchase": false, "billing": false }
}
```

`POST /api/billing/topup` → 403 `{ "code": "single_user", "message": "This is a self-hosted single-user instance.
There are no plans, top-ups or credits to buy; you pay your model provider directly." }` — no order, no checkout
URL.

Already real and unchanged: `GET /auth/me`, `GET /companion/usage` (credits 0, packs [], plan local),
`GET /allowance` (unmetered), `GET /companion/deadlines/:id/class` (`possible: false`).

## 4. Telemetry (acceptance log; never tokens or content)

- `kind: "shares"`: `create` (`reused`, `expires`), `read`, `rotate`, `revoke`, `public.read`
  (`ok` with counts, or `error` + `reason: token | expired | revoked | course`), `public.file` (`ok`/`error`),
  `join.refused` (`blocked` single-user or `error` + reason), `single_user.action` (`blocked`, `op`).
- `kind: "logo"`: `upload` (`mime`, `size`), `read` (`ok`, or `error` with `reason: missing | unused | none | token | expired | revoked | course`; `via: share` for the public route).
- `kind: "billing"`: `topup` (`blocked`).

## 5. Failure modes and recovery

| Failure | Detection | Behaviour / recovery |
|---|---|---|
| Guessing or spraying share tokens | `shares.public.read` error events, 429 responses | Uniform 404; per-client and global locks; no state changes. A valid link's missing file/logo 404s answer the same 404 but are not counted as failed guesses |
| Unhandled API error on a share path | `console.error` + `shares`/`storage` events | Path and error text pass through `redactSecretPath`; the token never reaches stderr or the acceptance log |
| Leaked link | Owner uses `Turn off sharing` / `New link…` | Revoke or rotate immediately kills the old code; logo/file routes die with it |
| Link outlives its purpose | `expires_at` reached | Public 404; owner read 410 `share_expired` and `share_id` cleared; create or rotate for a new link |
| Logo upload is not an image or too large | 422 with `errors.file`; nothing written or changed | Pick another PNG/JPEG/WebP ≤ 2 MiB |
| Logo file missing on disk | `GET /companion-logos/:id` or `/api/public/shares/:code/logo` 404, `logo.read` error event | Course shows the title-derived glyph again (the cover falls back on error) |
| Migration v2 fails | `MigrationFailedError` + `migration` error event | Transaction rolls back, host refuses to start, `pre-migration-v1` snapshot stays for rollback |
| Multi-user action attempted (join/leave/items/cards) | 403 `code: single_user`, logged `blocked` | Nothing written; UI shows the single-user message |

## 6. Not in this slice

Persistent `jobs` table and restart-time long-task status (scope 4, AC-DATA-05) is not included; it touches
backup/restore/delete and the writer queue and should be its own follow-up with its own regression pass.
— Delivered as the follow-up DEV-127: see [`jobs.md`](./jobs.md) (schema v3, `GET /api/jobs`).
