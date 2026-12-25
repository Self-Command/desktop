# Changelog

All notable changes to BiliMind Desktop. The format follows [Keep a Changelog](https://keepachangelog.com/en/1.1.0/),
and the project uses [semantic versioning](https://semver.org/).

## [Unreleased]

### Added

- **Whiteboard Highlighter and Line.** Whiteboards have two new tools, and the eleven existing tools keep their names, shortcuts and order. Highlighter (after Pen, shortcut H) draws a wide, see-through yellow stroke — about 2.6× the width of the Pen's Marker — so the grid and objects under it stay visible. Line (after Arrow) draws a straight connector with no arrowhead; its ends snap to objects and follow them when you move them, as Arrow does. Both work with Undo and Redo, survive a page reload or a server restart, and appear in PNG and PDF exports. Highlighter strokes can be erased, selected and moved; a Line can be selected, copied and deleted. On a phone, both tools are in More and the five-tool bar is unchanged. Neither tool has an options panel yet: Highlighter uses a fixed yellow and width, and Line uses the Arrow's colour and width. Boards made before this update open and draw as before.

**Self-hosted BiliMind Web (M1).** BiliMind now runs as a single-user web app you host yourself — in a browser on your computer, tablet or phone, with your data and your own AI key on your own machine.

- **Sign-in.** `/login` asks for one password, set by whoever deploys the instance (at least 12 characters). Sessions last 30 days and end when you sign out; the sign-up and password-reset endpoints reply that this instance has one account. After 5 wrong passwords sign-in waits 30 seconds, doubling up to 15 minutes. `node apps/web/dist/main.cjs --revoke-sessions` signs out every device.
- **Your own AI key.** Settings → AI key takes a DeepSeek or OpenRouter key and shows only its last four characters. The key is sealed on the server with AES-256-GCM from `BILIMIND_MASTER_KEY`; without a master key the file stays readable only by its owner and Settings says so. The host never calls `bilimind.com` or its subdomains, and the keyless BiliMind free option is off.
- **Local logs.** Settings → Local logs lists AI requests, spending, backups, sign-ins and blocked outbound calls, kept on the server, and exports them as JSONL. Keys, passwords, tokens and message contents are never written to the log.
- **Self-hosted identity.** The sign-in page footer and Settings → Preferences → "About this instance" say this is a self-hosted, unofficial build, link the upstream `bilimind/desktop` repository, and show the AGPL-3.0 licence and the version.
- **A single data directory.** Everything lives under `BILIMIND_DATA_DIR` (`/data` in Docker): `companion.db`, `files/`, `config/`, `logs/` and `backups/`. A restart or an upgrade keeps your account, settings and data.
- **Docker Compose deployment.** `docker-compose.yml` runs the app on an internal network with Caddy as the HTTPS front door; `deploy/.env.example` lists every setting. `Dockerfile`, `deploy/Caddyfile` and `deploy/Dockerfile.caddy` build both images.
- **Backup, restore and rollback scripts** in `deploy/scripts/` (also at `/app/ops/` in the image): `backup.sh` makes an online SQLite snapshot plus files, config and logs, excludes `auth.json` and `keys.json` by default (`--include-secrets` adds them; `master.key` is never included), and keeps the newest 7 archives; `restore.sh` checks the checksum and database, snapshots the previous data aside, keeps the live local log and existing secrets when the archive has none; `rollback.sh` returns to the previous image tag and, optionally, the pre-upgrade backup; `verify.sh` runs the post-deploy checks; `hash-password.mjs` makes a password hash.
- **Docs:** the self-hosting guide in [`docs/self-hosting.md`](docs/self-hosting.md), the operational runbook in [`docs/runbooks/self-hosted-web.md`](docs/runbooks/self-hosted-web.md), and the M1 deployment drill record in [`docs/runbooks/drills/2026-12-23-m1-deploy-drill.md`](docs/runbooks/drills/2026-12-23-m1-deploy-drill.md).

**Self-hosted BiliMind Web (M5).** M5 adds the hosted-only abilities to the self-hosted web build, merged into `main` on 2026-12-25.

- **Capability switches for voice, images and vision.** Settings → API keys → "AI capabilities" (and `GET/PUT /api/capabilities`) reads and changes one switch per capability — reading images, text-to-speech, speech-to-text and image generation — and stores it in `config/capabilities.json`. Every capability reuses the active OpenAI-compatible service (no second credential) and reports a real status (`ready`, `disabled`, `not_configured` or `unavailable`) with a reason; switches for capabilities the service lacks are disabled and say why, and a failed save rolls the switch back with a toast. DeepSeek and OpenRouter presets are treated as text-only: speech and image generation stay `not_configured` even when switched on, and image reading must be turned on with a vision model. A custom service reports `vision` ready by default, and the other three only after you switch them on. Web research is always `unavailable`, so annotated-image, video and resource blocks are not generated.
- **Unconfigured states in lessons instead of dead controls.** Audio, speaking, dialogue, illustration, transcript and explain-aloud blocks show a notice with the reason ("isn't set up here" when no service is configured, "is off" when switched off), a link to settings and **Try again**, which re-reads the capability state. Unconfigured blocks do not render Listen/Speak/Start controls and never fake audio, pictures or transcripts; dialogue keeps its typed conversation. Photo or PDF timetable import shows an inline reason and lets you pick another file when the model cannot read images.
- **Edit a web transcript.** When speech-to-text is ready and a web recording already has a transcript, its Transcript panel offers **Edit transcript** next to **Transcribe again**. Each line keeps its timecode; blank lines are dropped on save; an empty transcript is refused with a message; a failed save shows the reason with **Try again**. Saving writes the full `meta.transcript` and a fresh `preview` through `PATCH /api/companion/items/:id`, so the edited text is searchable and reopens as saved.
- **Speech, illustration and vision endpoints.** `GET /api/audio/voices`, `POST /api/audio/tts` (clips cached under `files/tts/`), `POST /api/speech/transcribe` (one-shot result, cached under `files/transcripts/`), `POST /api/speech/coach`, `POST /api/speech/dialogue`, and `POST /api/blocks/:id/illustration` (pictures under `files/illustrations/`, with progress, failure reason and retry, cost in the ledger). An unconfigured capability answers `503` with `code: "capability_not_configured"`, the capability, the reason and a settings link; nothing is faked.
- **Read-only course shares (server).** Create, read, rotate and revoke a share link for a course (`/api/companion/subjects/:id/share`, `/api/companion/shares/:id`, `…/code`): one live link per course, a 32-character token (192 bits), 30-day default expiry (1–365 days or never), and immediate invalidation on rotate or revoke. `GET /api/public/shares/<code>` returns the course's read-only data without signing in — topics, lessons with answer keys removed, deadlines, sessions, file metadata, and public file and logo reads — and refuses invalid, expired, revoked or deleted links with the same `404`. Public reads are rate-limited per client and share tokens are redacted from logs. Multi-user actions (join, membership, adding items or cards) answer `403` with `code: "single_user"` and write nothing. Schema v2 adds a `course_shares` table (expand only).
- **Share panel and public read-only pages.** The course page share panel creates, copies, replaces (`New link…`) and turns off (`Turn off sharing…`) the read-only link, with confirmation dialogs, a load-failure retry and no fabricated members, feed or progress; `Invite coursemates` in the course menu copies the same read-only link with single-user wording. `/shared/<code>` shows the shared course — topics, lessons with voice blocks as text only, dates and downloadable files — without signing in, with loading, empty, unavailable (`404`) and rate-limited (`429`) states; `/join/<code>` shows the same page plus a note that there is one account and no class to join. Pages are `noindex`.
- **Course cover pictures.** A course can take a PNG, JPEG or WebP cover up to 2 MB (`POST /api/companion/subjects/:id/logo`, served at `/api/companion-logos/<id>`); other formats are refused by the file's bytes.
- **Single-user surfaces.** Settings → Team, Plan & billing and Usage show one account, `Local (single user)`, no orders, invoices or credits, and the real AI spend and limits; Plan & billing adds AI spend, limits, "Orders and invoices — None", a note that upgrades and credit packs belong to the hosted service, and an AI keys link. `GET /api/companion/single-user` returns the same state; `POST /api/billing/topup` answers `403 single_user`; billing, subscription, orders and credits routes stay `404`. A class link (`/app/class/<id>`) opens a "Your class — Classes are hosted" fallback page instead of a 404; no class, teacher or institution page is invented (those pages are not in the exported UI).
- **Durable jobs across restarts.** Long-running work keeps a row in a `jobs` table (schema v3, expand only): backup/restore/delete, lesson generate/regenerate, block rewrite and folder build. `GET /api/jobs` (filters `kind`, `state`, `limit` 1–200, default 50) and `GET /api/jobs/:id` read them with a session; the 50 newest finished jobs are kept. On startup, any job still `running` becomes `failed` with `error.code: "interrupted"`, `retryable: true`, a message and a hint — and the local log records `jobs:interrupt` — while saved lesson content is kept. `GET /api/data/jobs` stays scoped to backup/restore/delete and now survives a restart. Backups include the jobs table; restoring a v2 archive migrates it; deleting all data keeps only the completed delete job. A delete that fails before its tables are cleared leaves in-flight lesson writes, rewrites and folder builds running, so they finish normally instead of sticking in `running`.
- **Two more lesson block types and image reading.** The web host enables the `exam` and `illustration` block types; `audio`, `speaking` and `dialogue` blocks are written only when their speech services are ready, so no dead blocks are generated. Chat image attachments, timetable photos and photo materials are read when the active service reads images; a text-only service refuses with a reason and a settings link instead of pretending to read the image.

**Capability boundary (Q3, Operator decision 2026-12-25; [ADR-009](docs/adrs/009-q3-capability-boundary-m5-acceptance.md), supersedes ADR-008).** The configured model service has a language model and image reading only; it has no text-to-speech, speech-to-text or image generation. Reading images is real on that service. Read-aloud, speaking practice, transcription and illustration generation stay in their "not configured + reason + switch to settings" state — no fake audio, pictures or transcripts — and their real output is recorded as `unknown` until a service providing `/audio/speech`, `/audio/transcriptions` or `/images/generations` is configured. Free alternatives (Edge TTS, which sends lesson text to Microsoft, and browser-local Whisper, which downloads a model from Hugging Face) are optional extensions, off by default and enabled only with the instance owner's explicit consent (ADR-001 decision 2).

### Changed

- **Build from a folder is available again in the self-hosted build.** Upload a folder `.zip` (up to 50 MB, 500 files, depth 4) or pick a directory under `BILIMIND_IMPORT_ROOT`, and the course is built in the background. This replaces the M1 dialog that said folder builds were unavailable.
- **The exported web UI can be built with a relative API base.** `BILIMIND_API_BASE` sets it: the self-hosted build uses `/api` on the same origin, and the desktop app keeps `app://bilimind/api`.
- **Schema additions are expand only.** The web host creates its own tables with `CREATE TABLE IF NOT EXISTS` — `sessions` in M1, `course_shares` in M5 (schema v2), `jobs` in M5 (schema v3, with two indexes) — and changes no existing table or row. Restoring a v2 archive migrates it to v3.

### Known issues

- **No restart-notice screen for interrupted jobs.** `GET /api/jobs` records a job interrupted by a restart as `failed` / `interrupted` (retryable, with a message and hint), but no interface reads `/api/jobs` yet; retry the lesson write, backup, restore, delete or folder build from its usual screen.
- **Q3 capability items stay `unknown` until a service provides them.** Real text-to-speech, speech-to-text and image-generation output cannot be verified with the current model service; the app shows the "not configured + reason" states instead and never fakes output. The real vision call with the Operator's own model is also unverified in CI (protocol and state paths are covered against a local fake provider). To resolve them, configure an OpenAI-compatible service with the matching endpoint and re-run the affected checks.
- **Free speech alternatives are off.** Edge TTS and browser-local Whisper are not enabled and need the instance owner's explicit consent before use (ADR-001 decision 2).
- The M5 surface list and the Q3 boundary in the self-hosting guide: [`docs/self-hosting.md`](docs/self-hosting.md). The M5 contracts: [`docs/api/m5-shares-and-single-user.md`](docs/api/m5-shares-and-single-user.md) and [`docs/api/jobs.md`](docs/api/jobs.md).

## [1.1.0] - 2026-11-09

The redesign from bilimind.com, on your computer: warm paper, Bili, and a calmer layout.

### Added

- The new look everywhere: Today, the chat, courses, lessons, notes, whiteboards and settings.
- A tasks board (To do, Doing, Done) with priorities, steps and times, and a full calendar with week and month views.
- Each course is one Path, with a Map or Weeks view and its dates in the corner.
- Courses get an icon and a colour, and you can start a course or write a lesson yourself, without AI.
- The interface in English, Spanish, French, Portuguese, Russian, Turkish and Uzbek.
- Downloads of any page as Word, Markdown or a PDF.

### Changed

- The first check of a topic comes a day after you study it; after right answers the next waits a week, then a month.
- The app icon is Bili.

## [1.0.0]

The desktop app is now the whole study companion, on your computer, with your own AI key. It replaces the earlier app.

### Added

- Chat, courses drafted from a chat, lessons, marking, history, notes, whiteboards, Today and a planner.
- Checks from memory, readiness from those checks, and the comparison with your real grade.
- Pasted announcements and exam timetable PDFs become suggested dates you confirm.
- Build from a folder runs the earlier pipeline, Checker and report included, and brings the result in as a course.

### Changed

- The default spending limit is $1 a course (was $0.25). The daily limit stays at $2.
- The repository is now github.com/bilimind/desktop.

### Removed

- The earlier Vue renderer, the WorkBuddy Expert Team package, and the event-era folders.

## [0.2.1] - 2026-10-21

### Changed

- While BiliMind free is paused, the app no longer offers it. A fresh install asks for a DeepSeek or OpenRouter
  key before the first build, says DeepSeek is the cheapest, and links to where you get each key. One switch,
  `FREE_TIER_ON` in `packages/engine/src/config.ts`, brings the free tier back in the app and the CLI
  ([server/free-proxy/README.md](server/free-proxy/README.md)).
- The website says "free and open source, bring your own key", with the measured 2 to 9 cents a course, and notes
  that BiliMind free is paused. `data-free-tier` on its `<html>` element flips the copy back.

## [0.2.0] - 2026-10-21

The first release for macOS and Linux, and the first one built for contributors.

### Added

- **macOS and Linux builds** next to Windows: a `.dmg` and `.zip` for Apple silicon and Intel (ad-hoc signed,
  not notarized), and an AppImage and a `.deb` for x64 Linux.
- macOS: the window buttons sit in the title bar, and the app has the App, Edit and Window menus (Cmd+Q, Cmd+C,
  Cmd+V, Cmd+W).
- Linux: the AppImage starts on Ubuntu 24.04 and later (its launcher adds `--no-sandbox` only where the OS blocks
  Chromium's sandbox), and the `.deb` installs an AppArmor profile so the installed app keeps the sandbox.
- A release workflow that builds the installers on Windows, macOS and Linux, plus the one-file CLI
  (`bilimind-cli.mjs` and `sql-wasm.wasm`), and publishes them with `SHA256SUMS.txt`.
- CI on every push and pull request, on Linux, Windows and macOS: install, typecheck, 338 tests, the build, the
  skill playbook tests, and a hidden-window smoke test of the desktop app on Linux.
- Contributor docs: [CONTRIBUTING.md](CONTRIBUTING.md), a [Code of Conduct](CODE_OF_CONDUCT.md),
  [SECURITY.md](SECURITY.md), issue forms and a pull request template.
- A mirror of the repository on GitLab ([avinmaster/bilimind-workbuddy](https://gitlab.com/avinmaster/bilimind-workbuddy)).

### Changed

- Dates in your sentence ("Wednesday 9am") and the review calendar now use your computer's time zone in the
  desktop app. They were Malaysian time (`Asia/Kuala_Lumpur`) for everyone. The CLI keeps that default for now.
- No balance reserve by default. The earlier build kept $3 (DeepSeek) and $4 (OpenRouter) back for its demo and
  refused calls below that; set `reserve_usd` in the config file to keep a floor.
- Messages name the config file as it is on your system: `~/.bilimind/config.json` on macOS and Linux,
  `%USERPROFILE%\.bilimind\config.json` on Windows.
- Installs from source use the public npm registry and Electron's GitHub downloads again (the earlier build
  pointed at a mirror because of the venue's firewall).
- Settings: the About text names the BiliMind team.

### Known issues

- **BiliMind free, the key-less provider, is paused.** Add a DeepSeek or OpenRouter key in Settings; the app says
  so at the first AI step if you have none.
- The builds are not code-signed. Windows SmartScreen and macOS Gatekeeper warn on first launch (see the README).
- The macOS build is new and has only been built and tested in CI, not on many Macs yet.

## [0.1.0] - 2026-10-10

The first build, for Windows (a portable `.exe` and an installer).

- One sentence and a folder of files in, a narrated course out: a Lead that plans to your exam date and weighs the
  past paper, Writers in parallel, a Coder that runs every exercise, a Checker that re-solves every auto-marked
  answer against your files with word-for-word quotes.
- The course workspace with an assistant that answers from your files and cites the file, page and quote.
- Exports: `index.html` (offline), `plan.md`, `REPORT.md`, `deck.csv` (Anki), `reviews.ics`, Markdown notes.
- BiliMind free (no key needed), DeepSeek and OpenRouter.
- The `bilimind` CLI and the WorkBuddy skill and Expert Team.

[Unreleased]: https://github.com/bilimind/desktop/compare/v0.2.1...HEAD
[0.2.1]: https://github.com/bilimind/desktop/compare/v0.2.0...v0.2.1
[0.2.0]: https://github.com/bilimind/desktop/compare/v0.1.0...v0.2.0
[0.1.0]: https://github.com/bilimind/desktop/releases/tag/v0.1.0
