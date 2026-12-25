<p align="center">
  <img src="apps/companion/resources/icon.png" width="88" height="88" alt="BiliMind">
</p>

<h1 align="center">BiliMind Desktop</h1>

<p align="center">
  A study app on your own computer: courses, written lessons, checks of what stuck, notes, whiteboards and a daily plan.<br>
  No account. It uses your own DeepSeek or OpenRouter key.
</p>

<p align="center">
  <a href="https://github.com/bilimind/desktop/actions/workflows/ci.yml"><img src="https://github.com/bilimind/desktop/actions/workflows/ci.yml/badge.svg" alt="CI"></a>
  <a href="LICENSE"><img src="https://img.shields.io/badge/license-AGPL--3.0-2340E6" alt="AGPL-3.0"></a>
</p>

## Self-hosted BiliMind Web (this fork)

This fork of [bilimind/desktop](https://github.com/bilimind/desktop) adds a **self-hosted web build** of BiliMind: the BiliMind web UI and API served from one Node process on a machine you control, behind your own HTTPS front door, with your data and your own AI key staying there. It is an unofficial build, not a BiliMind product or service. It keeps the upstream source, copyright and [AGPL-3.0](LICENSE) licence, and it does not use a BiliMind account, plan, quota or hosted service.

**How it relates to the desktop app.** Both apps run the same BiliMind engine (`packages/engine`) and the same companion API (`apps/companion/overlay/shell/src/api/`). Both draw their interface from the exported BiliMind web UI (`apps/companion/exported/`). The desktop app (`apps/companion` with Electron) still runs from this repository; the rest of this README describes it. The web build (`apps/web`) serves that UI and API over HTTP, so you open it in a browser on your computer, tablet or phone, and every device sees the same data.

**What the self-hosted web build includes**

- Single-user sign-in at `/login` with a password you set. The sign-up and password-reset endpoints are disabled with a single-user message.
- The exported web UI and its routes, stored in one data directory on your server: Today, courses, lessons, chat, notes, whiteboards, practice, checks, tasks, calendar, search and settings.
- Your own AI key: DeepSeek, OpenRouter or a custom OpenAI-compatible service in Settings → AI key. Keys are sealed with a server-side master key, and the host never calls `bilimind.com`. Spending limits and the real usage ledger are in Settings → Spending and Usage.
- Build from a folder: upload a folder `.zip` (up to 50 MB, 500 files, depth 4) or pick a directory under `BILIMIND_IMPORT_ROOT`; see [`docs/api/folder-import.md`](docs/api/folder-import.md).
- Global search, imports, third-party integrations, exports (including an offline course page and calendar `.ics`), application backup, restore and delete-all.
- Settings → Local logs: a local-only record of AI calls, spending, backups and account events that you can view and export.
- Docker Compose and Caddy deployment (`docker-compose.yml`, `deploy/`), with scripts to back up, restore, roll back and check the instance.

**M5 — hosted-only parity (merged 2026-12-25)**

- **Capability switches and endpoints.** Reading images, text-to-speech, speech-to-text and image generation each have a switch in Settings → API keys → "AI capabilities" (`GET/PUT /api/capabilities`, stored in `config/capabilities.json`) and reuse the active OpenAI-compatible service — no second credential. Every capability reports a real status (`ready`, `disabled`, `not_configured` or `unavailable`) with a reason; unsupported switches are disabled and say why. Text-only presets (DeepSeek, OpenRouter) never report speech or image generation as ready; web research is always `unavailable`, so annotated-image, video and resource blocks are not generated. `/api/audio/voices`, `/api/audio/tts`, `/api/speech/transcribe`, `/api/speech/coach`, `/api/speech/dialogue` and `/api/blocks/:id/illustration` answer `503` (`code: "capability_not_configured"`) with the reason and a settings link when a capability is not configured; nothing is faked.
- **Unconfigured states in lessons.** Audio, speaking, dialogue, illustration, transcript and explain-aloud blocks show a notice with the reason, a link to settings and **Try again** (which re-reads the capability state); no dead Listen/Speak controls and no fake audio, pictures or transcripts. Dialogue keeps its typed conversation. Photo or PDF timetable import is available with an inline reason and reselect when the model cannot read images. When speech-to-text is ready and a recording has a transcript, **Edit transcript** edits its lines in place (timecodes kept; saved through `PATCH /api/companion/items/:id`).
- **Read-only course shares and pages.** The course page share panel creates, copies, rotates and turns off one read-only link per course (32-character token, 30-day default expiry — 1–365 days or never — immediate invalidation on rotate or revoke, per-client rate limits, tokens redacted from logs). `GET /api/public/shares/<code>` and the public **`/shared/<code>`** page show the course's topics, lessons (answer keys stripped; voice blocks as text only), dates and downloadable files without signing in; `/join/<code>` opens the same page with a single-user note. Invalid, expired, revoked and deleted links all answer `404`. Schema v2 adds the `course_shares` table (expand only).
- **Course cover pictures.** A course can take a PNG, JPEG or WebP cover up to 2 MB; other formats are refused by the file's bytes.
- **Single-user surfaces.** Settings → Team, Plan & billing and Usage show one account, `Local (single user)`, no orders or credits and the real AI spend and limits. `GET /api/companion/single-user` returns the same state; `POST /api/billing/topup` answers `403 single_user`; multi-user actions answer with a single-user message, never a fake success. `/app/class/<id>` opens a "Classes are hosted" fallback page instead of a 404 (the exported UI has no class, teacher or institution pages; none are invented).
- **Durable jobs across restarts.** Long-running work keeps a row in a `jobs` table (schema v3, expand only): backup/restore/delete, lesson generate/regenerate, block rewrite and folder build. `GET /api/jobs` and `GET /api/jobs/:id` list and read them (Bearer, read-only; `kind`/`state`/`limit` filters; 50 newest finished rows kept). On restart, jobs still running become `failed` with `error.code: "interrupted"`, `retryable: true`, a message and a hint; already-saved lesson content is kept. There is no dedicated restart-notice screen yet — retry from the lesson or Settings → Account. See [`docs/api/jobs.md`](docs/api/jobs.md).
- **More block types and image reading.** The web host enables the `exam` and `illustration` block types; `audio`, `speaking` and `dialogue` blocks are written only when their speech services are ready. Chat images, timetable photos and photo materials are read when the active service reads images; a text-only service refuses with a reason and a settings link.

**Capability boundary (Q3, Operator decision 2026-12-25; [ADR-009](docs/adrs/009-q3-capability-boundary-m5-acceptance.md), supersedes ADR-008).** The configured model service has a language model and image reading only — no text-to-speech, speech-to-text or image generation. Reading images is real. Read-aloud, speaking practice, transcription and illustration generation stay in their "not configured + reason + switch to settings" state (no fake audio, pictures or transcripts), and their real capability is recorded as unknown until a service with `/audio/speech`, `/audio/transcriptions` or `/images/generations` is configured. Free alternatives — Edge TTS (sends lesson text to Microsoft) and browser-local Whisper (downloads a model from Hugging Face) — are optional extensions, off by default and enabled only with the instance owner's explicit consent (ADR-001 decision 2).

**Deploy it:** follow [docs/self-hosting.md](docs/self-hosting.md) (in Chinese) for requirements, Docker Compose and Node 24 installs, HTTPS, AI keys and capability switches, upgrades, backup, restore, rollback and troubleshooting. Operational details and the drill record are in [`docs/runbooks/self-hosted-web.md`](docs/runbooks/self-hosted-web.md) and [`docs/runbooks/drills/2026-12-23-m1-deploy-drill.md`](docs/runbooks/drills/2026-12-23-m1-deploy-drill.md).

## What works

- **Chat.** Ask about your notes and files, with citations. It can make notes, cards and drawings, and it asks you to try graded work first.
- **Courses from a chat.** Say what you want to learn. You review a draft path, then create it.
- **Lessons.** The model says what kind of knowledge a topic is, and the code picks the formats it must be taught in (19 block types). You can edit, rewrite a part, regenerate and restore history.
- **Build from a folder.** Point it at your slides and past papers. The Checker re-solves every auto-marked answer against your files, throws out what they contradict, and leaves its report in the course. One measured run: one PDF, 5 lessons, 165 seconds, $0.04 on DeepSeek.
- **Marking.** Exact answers are marked by code. Written answers are marked by your model against a rubric. If it can't be marked, it says so and scores nothing.
- **Checks.** Questions from memory, days after you studied. Only those count toward readiness, and readiness is compared with your real grade.
- **Today, a planner, a tasks board, a calendar, notes, whiteboards, flashcards.** These work offline.
- **Seven languages:** English, Spanish, French, Portuguese, Russian, Turkish and Uzbek.
- **Reads from you:** pasted announcements, a syllabus or an exam timetable PDF become suggested dates you confirm.
- **Spending limits:** $1 a course and $2 a day by default. You can change them in Settings, which also shows what each thing cost.

## Not here

These are on [bilimind.com](https://bilimind.com), the hosted version: sync across devices, mobile, classes, Moodle, timetable links, narration and speaking practice, search across everything, backups, and AI with no setup.

Your key's text models can't read photos, so a timetable photo is refused with the reason. Use a PDF instead.

## Platforms

Tested on Linux, as a package, end to end. Windows and macOS builds are set up in the release workflow, but this version hasn't been run on them, and the builds aren't code-signed.

## Privacy

Your data is in a folder on your computer, and your key is sealed with the system keychain where there is one. What leaves your computer, and only when you use it:

- The text a model reads goes to your AI provider: your question and the excerpts of your files it needs.
- A link you add is fetched from its site. Private and local addresses are refused.
- The code sandbox downloads its Python and SQL runtimes from cdn.jsdelivr.net the first time an exercise needs them.

There are no analytics and no account.

## Run from source

Node 22 or newer and pnpm 10.

```bash
git clone https://github.com/bilimind/desktop.git
cd desktop
corepack enable
pnpm install
pnpm start                                  # add ELECTRON_DISABLE_SANDBOX=1 on Ubuntu 24.04+
pnpm test
pnpm --filter @bilimind/companion e2e       # after spa and build; nothing shows on screen
pnpm dist                                   # installers for the OS you are on, in apps/companion/release/
```

`apps/companion` is the app, `packages/*` the engine, types and offline player, `apps/cli` the command line (it saves a course as one offline page, and its narration sends the words to Microsoft's online voice service), and `skills/bilimind` a skill built on it. More: [docs/DEVELOPERS.md](docs/DEVELOPERS.md).

## Licence

[AGPL-3.0](LICENSE). Sample courses: [showcase/courses](showcase/courses/).
