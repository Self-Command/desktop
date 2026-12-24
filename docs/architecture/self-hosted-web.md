# 自托管 BiliMind Web — 仓库差距分析与架构方案

- **状态**：Draft，待 Operator 决策（DEV-34）
- **作者**：@void（架构）
- **日期**：2026-12-23
- **代码基线**：`Self-Command/desktop` @ `02fb347`（fork of `bilimind/desktop` v1.1.0，上游 `5899658`）
- **需求基线**：DEV-33（`01a2a1c9-00b1-70b5-8ee7-2a4702e1c712`）
- **后续**：决策后由 @index 按 `docs/rfcs/` 归档 RFC，决定落定后归档 ADR。本文是架构设计与差距分析，不是 RFC/ADR 记录。
- **Q6 切片对齐**：2026-12-23 由 DEV-37 裁定（裁定表见 PR #4，`docs/product/`）；§8 的 Phase 0/1/2 范围与验收已按裁定同步，RFC-0001 对齐表同步更新。
- **可信度标注**：**verified** = 本轮读过仓库文件证实；**inferred** = 由代码结构推断、未运行验证；**assumed** = 假设，需确认。本轮只做静态阅读，**未安装依赖、未运行 `pnpm build` / `pnpm test`**；首次实现前应先跑一遍基线构建与测试。

---

## 0. 结论摘要（TL;DR）

- **推荐方案 A：同源 Node「Companion Web」宿主**——用同一份 `apps/companion` 的 API（`overlay/shell/src/api/` 的 `createApi()`，纯 `Request → Response`）与同一份构建出的 SPA（`merged/` → `nuxt generate`）跑在一个 Node 进程/容器里；把 Electron 专有的四块换成服务器实现：`protocol.handle` → Node HTTP 静态服务、`safeStorage` → 服务端 `Vault`、`dialog + utilityProcess` → 浏览器上传/子进程 worker、preload 注入的本地 cookie → 单用户密码登录 + Bearer 会话。
- **仓库已自带绝大部分“单人学习”能力**（Today、课程、课时生成、AI 对话、笔记/白板、练习/检查、任务/日历、客户端导出、多设备轮询同步）。**缺口集中在「服务器化外壳」与 12 类「托管版独有」能力**：登录、搜索、朗读/口语/转写、插图生成、日历订阅/ICS、Google/Notion/Moodle/YouTube 导入、分享/公开页、MCP、全量备份恢复、完整设置页、自定义模型服务。
- **`exported/` 不是 bilimind.com 的完整复刻**：它只有 companion SPA 的 20 个 `/app/*` 路由（含 3 个重定向占位）+ `/sandbox`，没有登录/注册、营销页、classes、billing、完整 settings 页。以“官方托管 Web UI 完整还原”为验收口径时，这一点必须先与 DEV-35 对齐（见 §9）。
- **需 Operator 决定的单向门 6 项**（§7）。最关键的两项：**暴露方式与鉴权模型（推荐 HTTPS 反代 + 单用户密码登录）**、**外部服务边界（TTS/STT/图像/视觉/第三方 OAuth 是否出境、用哪个服务）**。

---

## 1. 仓库资产盘点（路径证据）

| 目录 | 是什么 | 关键证据 | 与 bilimind.com 官方托管 Web UI 的关系 |
|---|---|---|---|
| `apps/companion/exported/` | 从 hosted app 单向导出的 companion SPA 与 shell 片段。729 文件 / 9.6 MB | `apps/companion/README.md:25`（“copied one way from the hosted app. Don't edit”）；`exported/app/pages/` 20 个 `/app/*` 路由 + `sandbox.vue`；`exported/i18n/locales/` 7 语言（en/es/fr/pt/ru/tr/uz）× 16 namespace；`exported/shell/src/{preload/preload.ts, main/*}` | **companion 子集，不是全站**。`exported/app/middleware/auth.global.ts` 引用 `/login`、`/register`、`/explore`、`/learn`、`/shared`、`/join`、`/checkout` 等路由，但对应页面不在导出内；`exported/app/layouts/workspace.vue`、`components/workspace/*`、`components/materials/*` 无路由挂载（遗留组件）。**仅凭仓库无法还原 hosted 全站页面** |
| `apps/companion/overlay/` | 桌面差异层。641 KB；`merge.mjs` 按同路径覆盖 `exported/` | `apps/companion/scripts/merge.mjs`（`merged` = exported + overlay，overlay 胜）；`overlay/shell/src/api/`（in-process API）；`overlay/shell/src/main/{main,protocol,folder-host}.ts`；`overlay/shell/src/preload/local.ts`；`overlay/app/pages/app/{settings,connect}.vue`；`overlay/app/institution/*`（空机构 stub）；`overlay/shared/pages.ts`（`PUBLIC_PAGES = []`） | 桌面版对 hosted 代码的全部改造都在这里；Web 化新增内容也应放这里（或新包），不改 `exported/` |
| `apps/companion/merged/`、`spa/`、`dist/` | 生成物，不入库 | `nuxt.config.ts`（`srcDir: 'merged/app'`、`ssr: false`、`apiBase: 'app://bilimind/api'`、`prerender.routes: ['/']`）；`scripts/spa.mjs`（检查 `200.html`）；`scripts/build.mjs`（esbuild：`main.cjs` / `worker/build.cjs` / `preload/preload.cjs`） | SPA 是 Nuxt 4 客户端渲染，所有深链回退 `200.html` |
| `packages/core` | 共享契约：类型、zod schema、archetype、grader、FSRS；无 I/O，Node 与浏览器通用 | `packages/core/src/blocks.ts:13,16`：`ENABLED_TYPES` 22 种（Tier A 18 + Tier B 4）；`DISABLED_TYPES = ['illustration','annotated_media','video','resource','exam']` | 单人学习功能的核心规则层 |
| `packages/engine` | 仅 Node 引擎：ingest（pdf/docx/pptx/html）、`llm.ts`（唯一模型调用入口 `callJson`）、outline/exam/plan/draft/validate/code-test/evidence/verdict/rewrite、`tts-edge.ts`（`msedge-tts`）、review、export、build | `packages/engine/CONTRACTS.md`；`packages/engine/package.json`（unpdf、mammoth、fflate、minisearch、msedge-tts、sql.js）；`packages/engine/src/config.ts:29` `PRESETS`（deepseek/openrouter/bilimind）；`:53` `FREE_TIER_ON = false` | 课时生成、检查、判分、离线课程构建的全部逻辑 |
| `packages/player` | 离线单文件 HTML 课程播放器（Vue 3 + Vite + `vite-plugin-singlefile`） | `packages/player/vite.config.ts`（`base:'./'`、`output.format:'iife'`、单文件内联）；`dist/player.html` 由 engine `build` 注入 `course.json` | CLI / folder 流水线的离线导出产物；Web 端可复用 |
| `apps/cli` + `skills/bilimind` | CLI（commander）与技能；可离线跑完整 pipeline，产出 `index.html`、`deck.csv`、`reviews.ics`、`REPORT.md` | `apps/cli/src/commands/*`；`skills/bilimind/SKILL.md` | 自托管可复用为运维/导出工具 |
| `server/free-proxy` | Cloudflare Worker（`desktop-api.bilimind.com/v1`），用团队 OpenRouter key 的免费代理；已暂停 | `server/free-proxy/README.md`（“paused since October 2026”）；`packages/engine/src/config.ts:53` `FREE_TIER_ON=false` | **官方托管服务，自托管不得依赖或部署** |
| `site/`、`showcase/`、`docs/` | 桌面版 GitHub Pages 营销站；3 门示例课程及源材料；开发者文档 + 空 `adrs/rfcs/product` | `site/index.html`；`showcase/courses/{bm-survival,boba-day-one,ds-final}`；`docs/DEVELOPERS.md`、`docs/how-it-works.md`、`docs/course-format.md` | 非产品代码；`site/` 不作为自托管入口 |

**当前数据流（桌面，verified）**

```mermaid
flowchart LR
  subgraph Electron["apps/companion (Electron)"]
    SPA["merged/app → Nuxt SPA<br/>apiBase = app://bilimind/api"] -->|fetch /api/*| PROTO["main/protocol.ts<br/>protocol.handle('app')"]
    PROTO --> API["overlay/shell/src/api<br/>createApi().handle(Request)"]
    PRE["preload/local.ts<br/>seeds bilimind_token=local"] -.-> SPA
    API --> DB[("dataDir/companion.db<br/>node:sqlite WAL")]
    API --> FILES["dataDir/files/"]
    API --> KEYS["dataDir/keys.json<br/>Vault = safeStorage"]
    API --> CFG["configDir/config.json + ledger.jsonl"]
    API --> ENG["@bilimind/engine callJson<br/>→ DeepSeek / OpenRouter"]
    API -->|folders.pick/build| FH["main/folder-host.ts<br/>dialog + utilityProcess.fork"]
    FH --> WORKER["worker/build.cjs<br/>runPipeline"]
  end
  SPA -.->|/search /audio/* /speech/* /blocks/:id/illustration<br/>/shares /imports /google /feed /mcp …| GAP(("404：hosted 独有，未实现"))
```

`apps/companion/README.md:30-31`：数据在 `companion.db`（`node:sqlite`）与 `files/`；AI key 在 `keys.json`，Electron `safeStorage` 封装（无 keychain 时为 0600 明文）。`overlay/shell/src/main/main.ts:202-208`：`createApi({ dataDir, configDir, userName, vault, fallbackFetch: net.fetch, folders })`。

---

## 2. 与 DEV-33 的差距矩阵

图例：**已有** = 仓库已有、可直接复用；**需改造** = 仓库已有但 Electron/服务器耦合需适配；**缺少** = 仓库没有、需新建。所有“已有”项的结论都来自阅读 `exported/` 与 `overlay/shell/src/api/` 源码。

| DEV-33 域 | 已有（证据） | 需自托管改造 | 缺少 / 需补齐（证据） |
|---|---|---|---|
| 1. 首页与学习工作台 | `/app` Today（`exported/app/pages/app/index.vue`）、`today.ts`、`planner.ts`、`week-plan.ts`、`calendar-grid.ts`、deadlines/readiness/grades 组件 | 仅服务器承载 | hosted 班级/机构卡片是空 stub（`overlay/app/institution/org.ts` 永远 `[]`；`today/Classes.vue:158` 链到 `?section=integrations`，设置页无此 section） |
| 2. 课程 | `/app/courses`、`/app/courses/[id]`（1807 行；Path/Map/Weeks、Grades、Notes、Materials、Practice、lessons/boards/notes/sandbox/AI 面板）；`lessons/routes.ts`；`records` 表（`store.ts:61`） | 无 | 无硬缺口（hosted `workspace` 布局为未挂路由的遗留） |
| 3. 课程创建与课时生成 | 对话式建课（`POST /companion/ask`、`propose.ts`）；`POST /companion/courses`、`/companion/courses/propose`、`/courses/:id/expand`（`lessons/routes.ts:49-75`）；`POST /nodes/:id/{progress,regenerate}`、`/nodes/:id/blocks/:id/rewrite`；revisions/restore/field diff（`lessons/revisions.ts`）；上传（`handler.ts:202,285`，`files.ts` 按字节嗅探：PDF/png/jpg/gif/webp/wav/mp3/ogg/webm/mp4/m4a/docx/pptx/xlsx/zip/txt/md/csv，50 MB）；`/companion/ingest/{text,file}`（`proof/routes.ts:91-92`）；`/companion/goals/from-sentence` | **folder 流水线**：`folder-host.ts:15-60` 用 Electron `dialog` + `utilityProcess.fork`，`worker/build.ts:5-6` 用 `parentPort`；`folder.ts:193-221` 持 token、一次一个构建、最多 500 文件 | 图片/视觉理解：`proof/routes.ts:17` `NO_PHOTOS` 明确拒绝；音视频转写/理解；`/companion/links/unfurl`、`/companion/imports/youtube`；`audio`/`speaking`/`dialogue` block 被 `writer.ts:28` `NEEDS_VOICE` 排除；`illustration`/`annotated_media`/`video`/`resource`/`exam` 在 core 禁用（`blocks.ts:16`） |
| 4. AI 对话 | `/app/chat/[[id]]`；`asker.ts`（线程、grounding、引用、SSE `start/status/delta/making/proposal/done/error`、断流 abort）；actions（`exported/app/companion/ai/actions.ts`：create_page/create_cards/create_board/write_lesson/add_tasks/add_deadline/create_course/draft_course/quiz）；`/companion/items/:id/{map,gaps}`；`drawing.ts`（SVG/scene） | SSE 经 Node HTTP 透传（不缓冲、断连 abort） | `/blocks/:id/illustration`（`useIllustration.ts:113`）；`/speech/dialogue`（`DialogueBlock.vue:66`）；视觉/多模态；`/assistant/chat`、`/artifacts/:id`、`/course-drafts/*`（hosted 遗留组件调用，未挂路由） |
| 5. 笔记与文档 | `/app/notes*`、`/app/p/new`、`/app/p/[id]`；TipTap + Yjs（`doc/persistence.ts`、`components/editor*`）；`GET /companion/items/:id/doc` + `POST /updates`（`handler.ts:414-420,483-501`）；导出 docx/md/txt/PDF（`export/use-export.ts`；浏览器 PDF 走 `window.print()`，`platform/web.ts`） | 仅 PDF 经打印对话框（浏览器无 `printToPdf`） | 无硬缺口 |
| 6. 白板 | `/app/b/[id]`、`/app/b/new`；`companion/board/*`（Konva/Leafer、ink、mindmap、templates、`board/persistence.ts`、`board/ai.ts` → `/companion/items/:id/map`）；客户端导出 PNG/PDF（`export/board.ts`） | 无（Yjs 更新走既有 API） | 多人协作（`shares.ts`、`board/presence.ts` 本地 stub：`createLocalPresence`）；DEV-33 允许单人使用时无实际协作，但入口/工具须在 |
| 7. 练习、考试与复习 | `/app/practice`（FSRS + `POST /companion/cards/:id/review`）、`/app/check`（`POST /companion/checks`、`/checks/:id/answer`，`proof/checks.ts`）；12 类题型组件（`components/assessments/*`）；`POST /assessments/:id/attempt`（`lessons/grading.ts`：精确题代码判、主观题 rubric 模型判、自评）；代码题沙箱（`useWasmSandbox`/`sandbox/runner.worker.ts`） | 沙箱首次从 `cdn.jsdelivr.net` 下载 Python/SQL 运行时（`README.md:46`）：离线/合规需本地托管或接受 | 口语/听力：`useSpeech.ts:224-226` **在浏览器端直接 abort**（“Speaking practice needs a speech-to-text service…”）；`/audio/*`、`/speech/*` 均未实现 |
| 8. 学习计划、任务与日历 | `/app/calendar`、`/app/tasks`、`/app/tasks/[id]`、`/app/d/[id]`；`planner.ts`、`today.ts`、`week-plan.ts`、`tasks.ts`；`GET /companion/today`、`POST /companion/plan/rebuild` | 无 | `/companion/ingest/ics`、`/companion/feed`（日历订阅链接；`repo.http.ts:116,135,137`、`settings/Calendar.vue`） |
| 9. 搜索、导入与第三方 | 上传（`files.ts`）；SSRF 安全链接抓取 `publicFetch`（`ask/public-fetch.ts`）；`ask/material.ts`（链接/日历读取）；客户端模块 `imports/{classroom,notion,links,quizlet}.ts`、`google/{signin,drive}.ts` | 无 | **`GET /search`**（`useSearch.ts:243`，命令面板整体失效；响应形状见 `types/api.ts` `SearchResponse`）；`/companion/links/unfurl`、`/companion/imports/{youtube,classroom*,notion*}`、`/companion/google/drive/files`、`/auth/google`、`/companion/connect/moodle/{launch,callback}`（`platform/electron.ts:109,120`）、`/companion/mcp/connections`（`settings/Assistants.vue:43,58`） |
| 10. 导出、备份与恢复 | 客户端导出：page docx/md/txt/PDF、board PNG/PDF、xlsx/csv、course zip、`backup()`（`export/use-export.ts`）；`bundle.ts:16` 明确**不含上传文件与录音**；离线课程 HTML 由 `packages/player` + engine `build`（仅 CLI/folder 流水线，对话建的课不在其中） | 全量备份需服务端（SQLite + `files/` + 配置） | 服务端备份/恢复接口、升级前备份、恢复 runbook；含上传文件的全量导出；对话课程的离线 HTML（可选） |
| 11. 设置与个人资料 | `PATCH /auth/profile`（名/locale/preferences，`handler.ts:334`）；`/credentials*`；`/companion/spending` + caps（`spend.ts`）；`Preferences.vue`；`ThemeSwitch`；7 语言 | `overlay/app/pages/app/settings.vue:9-15` 只有 `keys/spending/preferences` 三节；`exported/app/components/companion/settings/{Usage,Backup,Calendar,Assistants}.vue` 存在但未挂载；多处链接 `?section=usage` / `integrations` / `plan`（`SidebarUsage.vue:80`、`Composer.vue:464`、`today/Classes.vue:158`、`tasks/index.vue:486`）落回 `keys` | 完整 Settings 页重组（资料/头像、语言/时区/外观、AI 服务与模型、用量与费用、集成、导出/备份/恢复/删除、通知）；hosted 的 plan/billing/checkout 页面与入口 |
| 12. AI 能力 | `callJson`/`streamChat`；DeepSeek/OpenRouter preset（`engine/config.ts:29`）；key 管理（`credentials.ts:15` `PROVIDERS=['openrouter','deepseek']`）；账本与上限（`spend.ts`）；rubric 判分、checks、drawing、map/gaps | 支持 Operator 自配的任意 OpenAI 兼容服务（`EngineConfig.baseUrl` 可覆盖，`config.ts:214`；`createApi({baseUrl})` 仅测试用，`handler.ts:41`；`ProviderId` 是 union，`contracts.ts:59`） | 视觉、图像生成、TTS、STT、`/speech/{coach,dialogue}`；真实用量数据（`handler.ts:340-343` `/companion/usage` 恒返回 0）；`/credentials/openrouter` OAuth（`companion/openrouter.ts:74`） |
| 13. 官方特殊能力 | 跨设备一致：**已有**（服务端单一 DB + `bootstrap`/`changes` 每 60s + focus/online 同步，`exported/app/companion/store.ts:429-439`；Yjs 更新日志） | — | search、backup、calendar feed、Google/Classroom/Moodle/Notion、公开/只读分享页（`shares.ts`，`auth.global.ts` 已允许 `/shared`、`/join`、课程路由，但 `overlay/shared/pages.ts` 白名单为空且后端缺失）、朗读口语、图像生成、转写、视觉、classes |

**关键判断（verified）**：仓库已有能力覆盖 DEV-33 的主体单人学习流程，但“托管版独有”能力几乎全部落在 **缺少** 列；这不是“搬 UI”，而是给同一套 UI 补 server 端。`README.md:30-33` 的 “Not here” 清单（跨设备同步、mobile、classes、Moodle、timetable links、narration and speaking practice、search across everything、backups、AI with no setup）与上表互相印证；其中“跨设备同步”在 Web 化后**自动成立**（服务端单一数据源 + 轮询），其余需补齐。

---

## 3. 约束

- **C1 官方 UI 基线**：不改 `exported/`（`apps/companion/README.md:25`“Don't edit: the next export overwrites it”）；所有 UI 差异只进 `overlay/`；`merged/` 由 `merge.mjs` 生成。
- **C2 单用户安全**：未授权不可访问网络接口；电脑/平板/手机同源访问同一份数据。
- **C3 不依赖官方服务**：不得调用 `bilimind.com`、`desktop-api.bilimind.com`（free-proxy）、官方账号/套餐/额度；AI 走 Operator 自配模型服务。
- **C4 数据不丢**：刷新、重登、服务重启、版本升级后数据一致。
- **C5 长任务**：生成/转写/图片有真实进度、可重试、结果持久化。
- **C6 可运维、可升级、AGPL-3.0 合规**（`LICENSE`、`package.json` `AGPL-3.0-only`）。
- **C7 上游可合并**：新能力优先放 overlay 新文件或新包，少改上游文件；不引入与上游冲突的大改。

---

## 4. 方案选项与权衡

### 选项 A（推荐）：同源 Node「Companion Web」宿主，直接复用 `createApi`

**思路**：`overlay/shell/src/api/handler.ts:506-516` 的 `createApi()` 已经是一个与 Electron 无关的 `(Request) => Promise<Response>` 处理器（数据层 `store.ts` 只用 `node:sqlite` 与 `node:fs`，AI 层只用 `@bilimind/engine` 与全局 `fetch`）。把它原样挂到一个 Node HTTP 服务器上，用同一份构建出的 SPA 通过相对 `/api` 访问；Electron 专有的四块用服务器实现替换。

```
[浏览器：电脑 / 平板 / 手机]
      │ HTTPS（TLS 终结于 Caddy/nginx/Tailscale Serve）
      ▼
[apps/web（Node 24 单进程）]
  ├─ POST /api/auth/login|logout  （新增：单用户密码 + 会话）
  ├─ /api/* ──► Node↔Fetch 适配器 ──► createApi().handle(req)   ← overlay/shell/src/api/* 原样复用
  │                                       ├─ SQLite companion.db (node:sqlite, WAL)
  │                                       ├─ dataDir/files/
  │                                       ├─ Vault(server AES-GCM) ← keys.json
  │                                       ├─ engine callJson ──► Operator 模型服务
  │                                       └─ FolderDeps(Node) ──► child_process.fork(worker/build.cjs)  （Phase 1）
  ├─ 静态 SPA（spa/、200.html 回退、CSP、缓存头）  ← 构建自 merged/（exported + overlay，不改 exported）
  └─ 管理/备份（仅本机或 admin token）
```

**具体构件**

1. **构建（复用现有流水线）**
   - `scripts/merge.mjs` 不变；新增 Web 入口（放 `overlay/shell/src/web/main.ts` 或新包）与 `scripts/build-web.mjs`，沿用 `scripts/build.mjs` 的 esbuild 设定（Node 22 target、`i18n-shell` 插件）。
   - SPA 用现有 `nuxt.config.ts` 构建，只把 `apiBase` 改为 `/api`（`nuxt.config.ts:33` 目前硬编码 `app://bilimind/api`；改为读 `process.env.BILIMIND_API_BASE ?? 'app://bilimind/api'`，桌面构建默认值不变）。产物仍是 `spa/`（`200.html`，`scripts/spa.mjs`）。
   - `merged/shell/src/api/*` 的相对导入（如 `handler.ts:6-8` 的 `../../../app/companion/readiness.ts`）以 `merged/` 为根才能解析——**构建必须在 `merge` 之后从 `merged/` 出发**（现有 `build.mjs` 也是这样）。
2. **静态服务**：照搬 `overlay/shell/src/main/protocol.ts:81-158` 的逻辑（目录穿越防护 `resolveInside`、MIME 表、`/_nuxt/` immutable、非资源路径回退 `200.html`、缺失资源 404、基于 HTML 内联脚本哈希的 CSP，`connect-src 'self'`）；用 `node:http` 实现，不依赖 Electron。
3. **API 适配**：`node:http` 的 `IncomingMessage` → WHATWG `Request`（流式 body、`FormData`、`AbortSignal`）；`Response` → 响应写回，正确透传 JSON、SSE（`text/event-stream`，不缓冲、`X-Accel-Buffering: no`、客户端断开触发 `cancel()` → `stop.abort()`，`handler.ts:253-281` 已有）与 `Range` 文件流（`files.ts:55-71`）。`handle()` 自己会去掉 `/api` 前缀（`handler.ts:508`）。
4. **服务器化替换（`createApi` 的注入项，`handler.ts:33-48`）**
   - `Vault`（`credentials.ts:19`）：AES-256-GCM 实现，主密钥来自 `BILIMIND_MASTER_KEY`（env 或 0600 文件）；`available: true` 时 `keys.json` 加密。无主密钥时退化为 0600 明文，`KeyStorage.vue` 已有提示路径。
   - `dataDir` / `configDir`：单一数据根 `BILIMIND_DATA_DIR`（默认 `./data`）：`companion.db`、`files/`、`keys.json`、`drafts/`、`config/config.json`、`config/ledger.jsonl`、`backups/`。
   - `folders`（`FolderDeps`，`lessons/folder.ts:23-29`，**Phase 1 落地，见 §8**）：`pick()` 改为浏览器上传（zip 解包到 `dataDir/imports/<token>/`，带路径穿越/zip bomb 防护、沿用 500 文件/深度 4 上限 `folder.ts:20-35`）或服务端只读目录 `BILIMIND_IMPORT_ROOT`；`build()` 用 `node:child_process.fork` 起 `worker/build.cjs`（新增 Node 入口：`process.on('message')`，复用 `runPipeline`）；`stop()` kill 子进程。**注意**：现有 `worker/build.ts:5-6` 用的是 Electron `utilityProcess` 的 `process.parentPort`，Node `fork` 没有该对象，需要新入口或改用 `worker_threads`。Phase 0 不注入 `folders`（`handler.ts:47` 缺省），`folder.ts:217` 返回明确不可用状态。
   - `fallbackFetch`：Node 全局 `fetch`（桌面传 `net.fetch`，`main.ts:207`）；`userName`：读配置/环境。
   - `preload/local.ts` 的 `bilimind_token=local` 只对 `app:` 生效，Web 不需要，改为真实登录（下条）。
5. **单用户鉴权（推荐 A1：应用内登录 + Bearer 会话）**
   - 新增 `overlay/app/pages/login.vue`（overlay 文件，不改 exported）。现有 SPA 已为此留好全部接口：`auth.global.ts` 把 `/login` 列入 `PUBLIC_ROUTES`，未登录访问任何页面重定向到 `/login?next=…`；`useAuth().login()`（`useAuth.ts:220-224`）调 `POST /auth/login` 得到 `AuthSession { token, user, organization, subscription }` 并写入 `bilimind_token` cookie；`useApi`（`useApi.ts:90,277-278`）把 cookie 作为 `Authorization: Bearer` 发送；401 时 `handleUnauthorized`（`useApi.ts:132-148`）清 cookie 并跳 `/login`。
   - 服务端新增 `POST /api/auth/login`：校验单一密码哈希（scrypt/argon2，存数据根 `auth.json` 0600 或 `BILIMIND_PASSWORD_HASH`；支持首次用 `BILIMIND_PASSWORD` 初始化）；签发 256-bit 随机会话 token（`sessions` 表存 token 哈希、过期 30 天、可吊销）；响应体复用 `handler.ts:67-73` `me()` 的形状。`POST /auth/logout` 删会话。鉴权中间件覆盖全部 `/api/*`（`/auth/login` 除外），未认证返回 401（SPA 自行处理跳转）。
   - **HTTPS 是硬约束**：`authCookieOptions()` 生产构建设 `secure: true`（`useApi.ts:107`），明文 HTTP（`http://192.168.x.x`）浏览器不会保存 cookie（`http://localhost` 例外）。所以推荐前置 TLS 反代（Caddy 自动证书、Tailscale Serve、或内网自签 CA）。不接受 TLS 时只有二选一：overlay 覆盖 `useApi.ts` 改 cookie 选项（改导出代码语义，不推荐），或反代 Basic Auth + 注入 cookie（A2，见下）。
   - **A2（备选，不推荐默认）**：反代 Basic Auth 做边界，服务端在 HTML 响应注入 `Set-Cookie: bilimind_token=local; Secure; SameSite=Lax` 让 SPA 认为已登录。问题：认证与退出登录分离、SSE/长连接需要反代调参、多一层配置。
6. **多设备同源**：服务端单一 SQLite + `files/`；SPA 启动 `GET /companion/bootstrap`，之后 `GET /companion/changes?since=` 在 focus、online 与每 60 秒拉取（`exported/app/companion/store.ts:429-439`），本地 outbox 补发离线写（`store.ts:126-127,194`）；Yjs 文档（页面/白板）经 `GET /items/:id/doc` + `POST /updates` 合并（`doc/persistence.ts`、`board/persistence.ts`）。双端并发写策略（DEV-67 / DEV-76，口径见 `docs/product/m3a-ac-rulings.md` §9 R4）：文档正文与白板走 Yjs CRDT 合并（双方编辑都保留，不丢内容）；行字段按字段级合并——DEV-67 起 SPA `store.upsert` 只发与本地副本不同的字段（`overlay/app/companion/row-patch.ts` `editFields`），服务端 `rows.ts:209-231` `updateRow` 按 `{...row, ...fields}` 合并，不同字段互不覆盖；同一行同一字段并发按到达顺序后写胜（无版本校验/409），两设备在下次同步（focus / online / ≤60 秒）或刷新后收敛为同一最终值，被替代的单字段值由用户重新操作恢复（卡片复习按 `reviewed_at` 只接受较新复习；删除行拒绝旧副本重建，409）。
7. **AI 自配模型**：沿用 `credentials.ts:150-166` 生成 `EngineConfig`；扩展读取 Operator 配置（`config.json` 的 `base_url` / `models` 已被 engine `config.ts:189-220` 解析；desktop 的 `credentials.ts` 目前只取 `PRESETS[provider]`）。建议增加 `custom`（OpenAI 兼容 `baseUrl` + `models.fast/smart`，密钥进 `Vault`），禁止 `bilimind` free provider（默认已关，且 Web 端应显式剔除）。价格表未知模型按 `llm.ts` `UNKNOWN_PRICE` 估算或由 Operator 配置单价（见 §7 决策 2/3）。**阶段边界（DEV-37 ①）**：Phase 0（M1）只用现有 preset 凭据（`AI key` 节：OpenRouter / DeepSeek）与 `Spending` 真实账本/上限；`custom` provider 属 Phase 1（M4，`AC-SET-11`）；`createApi` 的 `ApiOptions.baseUrl`（`handler.ts:40-41`，注释写明“for the tests' fake one”）保持测试专用，**不在 Phase 0 或生产启用**。
8. **长任务与重启**
   - 课时生成：`writer.ts` 进程内队列 `POOL = 2`（`:22`），`/nodes/:id` 轮询 `status` 与内存 draft（`draftOf`）；启动时 `writer.ts:149-160` 把未完成的 `queued/generating` 节点复位为 `ready|stub` 并清 `rewriting_since` → 重启不丢已保存内容，用户可重触发。V1 接受；V1.1 可加 `jobs` 表做持久状态/重启提示。
   - 对话 SSE：断连即 abort provider（`handler.ts:278-280`），问题已先落库。
   - Folder 构建：子进程 + `DELETE /companion/folders/build` 取消（`handler.ts:365`），一次一个（`folder.ts:219`）。
9. **备份与恢复**：新增运维脚本/仅本机管理端点：`VACUUM INTO` 生成一致快照 `companion.db` + 打包 `files/`、`config/`（默认不含 `keys.json`，单独加密导出）→ `backups/`；恢复 = 停服 → 解包到空数据根 → 校验 `PRAGMA integrity_check` → 启动；升级前自动备份。客户端 `Backup.vue`（`backupZip`）保留为“课程/笔记导出”，但按 `bundle.ts:16` 它不含上传文件，**完整备份以服务端为准**。
10. **搜索**：新增 `GET /api/search`（overlay API 新文件），对 `rows`/`records` 文本（课程、主题、页面/笔记、课时块、资料标题）建 SQLite FTS5（或数据量小用 engine 已依赖的 `minisearch` 内存索引），返回 `SearchResponse` 形状（`exported/app/types/api.ts` `SearchResponse`：`groups/retrieval/degraded`）；`useSearch.ts:243` 即恢复。

**优点**
- 官方 UI（`exported/` 20 个 `/app/*` 路由 + 308 组件）与官方 API（`handler.ts`、`lessons/routes.ts`、`asker.ts`、`proof/*`、`writer.ts` 等约 2500+ 行）**零重写**；两端共用一套代码与测试（`apps/companion/test/*`：api/ask/lessons/planner/proof + fake provider e2e）。
- 同源：无 CORS、cookie/SSE/下载/打印全部简单；静态与 API 一个进程，部署即一个容器。
- 新增代码面小：传输层 + 鉴权 + vault/folders 适配 + 缺失端点。
- 上游可合并：`exported/` 不动；新页面/端点都以 overlay 新文件或新包出现。

**缺点**
- Web 宿主耦合 `merged/` 构建顺序与相对导入（`handler.ts:6-8`）；上游若重排 overlay，Web 入口要跟着动。
- `api` 代码约定必须保持 Electron-free；当前只有 `folders` 依赖 `main/folder-host.ts` 类型（已通过注入隔离）。
- 缺失的 hosted 端点仍要逐个实现，只是落在同一个 handler 内；大量 UI（完整设置、classes/billing 等）仍需前端做（overlay）。
- 单进程 SQLite 写事务串行（`store.ts:159-169` `BEGIN IMMEDIATE`）——单用户足够；多进程水平扩展不支持。

**工作量（inferred，单人）**：Web 宿主 + 登录 + vault/folders + 构建/部署脚本 ≈ 3–5 人日；缺口按 §8 分阶段。

---

### 选项 B：独立重写后端（standalone API 服务）

**思路**：新建 `apps/api`（Fastify/Hono 等）+ 独立 schema/迁移/持久任务队列，复刻 `exported/` SPA 所需的 `/api/*` 契约；桌面端保持不动，两套后端长期并存。

**优点**：服务器架构从零设计（会话、迁移、持久任务、FTS、备份）；不依赖 Nuxt/Electron 构建链；可独立测试与演进。

**缺点**：必须逐条复刻已验证的契约——`{data}` 包装与 422 `errors` 字段（`respond.ts`、`rules.ts`）、SSE 事件名与负载（`handler.ts:262-281`）、`wireTime` 秒级 ISO（`store.ts`）、rows 同步游标（`bootstrap`/`changes`）、Yjs 更新日志（`item_updates`）、revision/blocks/attempts 行为、`writer.ts` 的补全/校验语义等；任何偏差都会让 UI 静默退化或崩坏。上游 desktop 的 API 会随版本演进，`exported/` 下一次导出带来新端点时两边都要改，**永久漂移**。对单人自托管是负收益。仅当未来要做多用户/SaaS/非 SQLite 存储时才值得（也超出 DEV-33）。

---

### 选项 C（不推荐，仅记录）：把 Electron 桌面当服务端

headless Electron + 远程桌面或浏览器串流。零 API 适配，但手机浏览器体验差、HTTPS/多设备 cookie 与下载行为不成立、资源占用高、升级受 Electron 平台限制，与 DEV-33 “Web 成品 + 手机浏览器完整使用” 冲突。

---

### 推荐与后果

**推荐选项 A。** 它是唯一能同时满足“沿用仓库官方 Web UI（`exported/`）”“不依赖 BiliMind 官方服务”“单用户可维护”的路径；核心功能已由仓库提供，缺的是外壳与 hosted 增强，A 让这些增强作为新模块长在现有 API 旁边，测试与 fake provider 基建直接复用。

**选择的后果**：
- 自托管版本成为一个新的 workspace 包/应用（建议 `apps/web`），依赖 `apps/companion` 的 `merged/` 产物；构建顺序固定为 `merge → (spa, api bundle, web bundle)`。
- 后续上游同步（合并 `bilimind/desktop` 新提交）需重跑一遍基线测试；`exported/` 更新自动进入，新 UI 引用的新端点若未实现会成为新的“缺少”项，需要一轮对账（可用 `useApi` 调用清单自动比对）。
- 所有 hosted 缺失端点在 overlay API 内实现，桌面端也会获得这些端点（无副作用，除非桌面端 UI 未暴露）。

---

## 5. 缺口补齐建议（按能力）

| 能力 | 现状证据 | 建议实现 | 外部依赖 |
|---|---|---|---|
| 登录/会话 | `overlay` 无 `/login` 页；`useApi.ts:132-148`、`auth.global.ts` 已具备跳转；`preload/local.ts` 仅 `app:` 注入 cookie | 服务端 `POST /auth/login`（单密码）+ `sessions` 表；overlay `login.vue`；HTTPS 反代 | 无（TLS 证书/域名按决策 1） |
| 搜索 `GET /search` | `useSearch.ts:243` 调 `/search`，overlay 无此路由 | SQLite FTS5 或 `minisearch` 索引；返回 `SearchResponse` | 无 |
| Folder 输入 | `folder-host.ts` Electron dialog + `utilityProcess` | zip 上传或服务端目录 + `child_process.fork` Node worker | 无（Phase 1；M4 `AC-CRT-04`，见 §8） |
| 备份/恢复 | 仅客户端 `bundle.ts`（不含上传文件） | `VACUUM INTO` + 打包 `files/`/`config/`；恢复 runbook；升级前自动备份 | 无 |
| 朗读 `/audio/tts`、`/audio/voices` | `useAudio.ts:123,138`；engine 有 `tts-edge.ts`（`msedge-tts`，发文本给 Microsoft 在线语音） | 走 Operator 配置的 OpenAI 兼容 `/audio/speech`，或经同意使用 Edge TTS；服务端按文本+voice 缓存音频 | **是**（决策 2） |
| 口语/转写 `/speech/{transcribe,coach,dialogue}` | `useSpeech.ts:264,347`、`DialogueBlock.vue:66`；`useSpeech.ts:224-226` 浏览器端直接 abort；客户端有 `companion/transcribe/`（`onnx-community/whisper-base`，需从 Hugging Face Hub 下载 80–210 MB） | transcribe 走 Operator 配置的 `/audio/transcriptions`，或启用浏览器本地 Whisper（模型下载需同意）；coach/dialogue 走文本模型；放开 `writer.ts:28` `NEEDS_VOICE` | **是**（决策 2） |
| 插图 `/blocks/:id/illustration` | `useIllustration.ts:113`；core `blocks.ts:16` 禁用 `illustration` | 接入 Operator 配置的图像生成服务；结果落 `files/`；仅 Web 构建启用该 block（不改桌面默认） | **是**（决策 2） |
| 视觉理解 | `proof/routes.ts:17` `NO_PHOTOS`（文本模型不能读图） | 接入支持视觉的模型服务后放开图片上传/解析 | **是**（决策 2） |
| 日历订阅/ICS | `repo.http.ts:116,135,137`；overlay 无 `/companion/feed`、`/companion/ingest/ics` | 本地实现：带 token 的只读 ICS 路由（`/api/companion/feed/<token>.ics`，无需登录）+ ICS 解析写入 signals/sessions/deadlines | 无 |
| 链接/YouTube 导入 | `imports/links.ts`、`imports/youtube` 客户端已调端点 | `/companion/links/unfurl` 用 `publicFetch` 抓取 og 信息；YouTube 字幕抓取需评估外部访问与条款 | 部分（YouTube） |
| Google Drive/Calendar/Classroom | `google/{signin,drive}.ts`、`imports/classroom.ts` 调 `/auth/google`、`/companion/google/drive/files`、`/companion/imports/classroom*` | Google Calendar 可用 ICS 链接免 OAuth；Drive/Classroom 需 Operator 自建 Google Cloud OAuth 应用并配置回调 | **是**（决策 2） |
| Notion / Moodle / Quizlet | `imports/{notion,links,quizlet}.ts`；`platform/web.ts:79` `moodleSignIn:false` | Notion/Moodle 需各自 OAuth/集成端点；Quizlet 可能是客户端解析（需进一步核对 `imports/quizlet.ts`） | **是**（决策 2） |
| 分享/公开页 | `shares.ts` 调 `/companion/shares/*`、`/public/shares/:code`；`auth.global.ts` 已放行 `/shared`、`/join`、课程路由；`overlay/shared/pages.ts` 为空 | 单人语义：只读分享链接（token URL）可真实实现；多人加入/协作流返回单用户状态 | 无 |
| 设置页完整化 | 见矩阵第 11 行 | overlay 重组 settings 页面，复用 `exported` 的 `Preferences/Usage/Backup/Calendar/Assistants` 组件 + 新组件；`?section=usage` / `integrations` / `plan` 必须命中 | 无 |
| `/companion/usage` 真实数据 | `handler.ts:340-343` 返回全 0 | 用 `spend.ts`/`ledger.jsonl` 汇总今日/近 7 天/按阶段费用；单用户无需 credits | 无（Phase 1；M4 `AC-SET-12`） |
| `custom` 模型 provider | `credentials.ts:15` 仅两 preset | 增加 custom OpenAI 兼容配置；模型列表可选填 | 无（Phase 1；M4 `AC-SET-11`） |

---

## 6. 关键数据与可靠性设计

- **存储**：`companion.db`（WAL）+ `files/` + `config/`。表结构见 `store.ts:23-69`：`rows`（泛化 JSON 行，`updated_ms` 供 `changes` 游标）、`item_updates`/`item_snapshots`（Yjs）、`card_reviews`、`meta`、`threads`/`messages`、`records`（course/node/block/assessment/attempt/revision/annotation/attachment/review，整数自增 id）。
- **迁移**：目前只有 `CREATE TABLE IF NOT EXISTS`，**没有 schema 版本**（`store.ts:24-69`）。建议 V1 加 `PRAGMA user_version` 顺序迁移；升级脚本先备份再迁移，失败回滚（保留旧文件）。
- **崩溃一致性**：写事务 `BEGIN IMMEDIATE … COMMIT`（`store.ts:160-169`）；上传先写文件再写行（`handler.ts:310-323`），失败不留孤儿行。SQLite 在线备份用 `VACUUM INTO`（避免拷贝 WAL 中途不一致）。
- **安全边界**：`) 所有 `/api/*` 除 `/auth/login` 外需 Bearer；`/api/companion-files/:id` 与 `/attachments/:uuid/file` 同样受中间件保护；上传按字节嗅探并拒绝 HTML/SVG（`files.ts:22-48`）；链接抓取已有 SSRF 防护（`ask/public-fetch.ts`）；`resolveInside` 防目录穿越（`protocol.ts:104`）；CSP 保留（`protocol.ts:81-102`，`connect-src 'self'`）。
- **登录限速**：单用户场景对 `/auth/login` 做失败退避（按 IP + 全局），反代配 `X-Forwarded-For` 仅在可信网络下启用。
- **可观测性**：服务端结构化日志（请求路径/状态/耗时，绝不记录 key 或 body）；健康检查 `GET /api/health`（无需登录，返回 `{ok:true}`）；错误沿用 `handler.ts:511-515`。磁盘/备份失败告警由部署层负责（单机）。
- **升级路径**：`git pull`（或镜像新 tag）→ 自动备份 → `pnpm install` → `merge/spa/build` → 重启；回滚 = 停止 → 恢复上一版镜像 + 备份数据目录。数据目录独立于代码/容器层。

---

## 7. 单向门与 Operator 决策清单

每项给出推荐与代价。**决策 1、2、6 是真正的单向门**（改动代价高或影响产品边界）。

| # | 决策 | 推荐 | 代价 / 不选的后果 |
|---|---|---|---|
| 1 | **暴露方式与传输安全** | 默认只监听 `127.0.0.1`，前置 HTTPS 反代（Caddy 自动证书 / Tailscale Serve / 内网自签 CA）+ 应用内单用户密码登录 + Bearer 会话（A1） | 需要域名/证书或 Tailscale 客户端；纯 HTTP 局域网下 `useApi.ts:107` 的 `secure` cookie 不生效，只能改 overlay `useApi.ts` 或退到反代 Basic Auth（A2），安全性与维护性更差 |
| 2 | **外部服务边界**（TTS/STT/图像/视觉/第三方 OAuth/YouTube） | 一律走 Operator 自配的 OpenAI 兼容服务；设置里逐项开关，默认禁止出境；免费外部服务（Edge TTS、Hugging Face 模型、jsdelivr 运行时）需显式同意后启用 | 需要 Operator 提供可用模型/密钥；不支持的能力只能显示“未配置 + 原因 + 重试”。**决定 DEV-33 §6/§7 哪些能力算“真实可用”** |
| 3 | **数据根与密钥保管** | 单数据根 `BILIMIND_DATA_DIR`；`BILIMIND_MASTER_KEY` 加密 `keys.json`；备份默认不含密钥 | 主密钥丢失 → AI key 重填（业务数据不受影响）；不设主密钥则 0600 明文（`KeyStorage.vue` 提示） |
| 4 | **Build from a folder 输入方式** | 浏览器上传 zip（≤50 MB、解包上限沿用 500 文件/深度 4）并保留服务端目录 `BILIMIND_IMPORT_ROOT` 作为备选（Phase 1；M4 `AC-CRT-04`） | 需要新 overlay UI（`overlay/app/companion/folder.ts` 可改，`exported` 不动）+ 解包安全加固 |
| 5 | **备份策略** | 升级前自动备份 + 每日保留 N 份到 `backups/`（可配外部挂载路径）；恢复手工停服执行（runbook） | 磁盘占用；无在线恢复（单人可接受） |
| 6 | **“完整还原 bilimind.com”的验收基线** | 以仓库 `exported/`（companion SPA）+ README “Not here” 清单为基线，缺失能力按 §5 补齐；若要求逐页对账 bilimind.com，由 Operator 提供可访问页面/截图清单 | 与 DEV-33“完整还原官方 Web UI”的字面要求可能存在差距；**最可能与 DEV-35 验收口径冲突**（见 §9） |

---

## 8. 分阶段落地建议（含 cut lines）

> 实现顺序按“主路径先通、外部依赖后置”。每阶段结束都是一个可部署、可验收的版本。
>
> **切片口径（DEV-37，2026-12-23）**：本节已按 PRD §8.1 的 Q6 裁定表（PR #4）同步——① M1 的「自配 AI」收窄为现有 `AI key` preset 凭据 + `Spending` 真实账本/上限；② `FolderDeps` 由 Phase 0 移到 Phase 1，`AC-CRT-04` 由 M2 移到 M4；③ 8 类块按 Phase 2 分条件启用，`AC-CRT-06` 拆分 M2 19 类 / M5 8 类（`AC-CRT-13`）。方案 A 与 7 项决策不变。

### Phase 0 — Web 宿主 MVP（先能日常用）
- **范围**：`apps/web`（Node HTTP 适配 + 静态 SPA + CSP + 缓存头）；`nuxt.config.ts` `apiBase` 环境变量；overlay `pages/login.vue` + 服务端 `/auth/login|logout` + 会话中间件；`Vault`（AES-GCM）；`/api/health`；Dockerfile/Compose + Caddy 示例 + 备份/恢复 runbook；CI 增加 web 冒烟（起服务 + fake provider + 401→login→bootstrap→SSE）。
  - **AI 与用量（DEV-37 ①）**：只走现有 `AI key` 节（OpenRouter / DeepSeek preset 凭据）与 `Spending` 节（`spend.ts` 真实账本费用 + 可设上限，超限阻断）；**不启用 `ApiOptions.baseUrl`**（`handler.ts:40-41` 保持测试专用）；`custom` provider（`AC-SET-11`）与 `/companion/usage` 真实数据（`AC-SET-12`）留 Phase 1 / M4。
  - **FolderDeps 不在 Phase 0（DEV-37 ②）**：`createApi` 不注入 `folders`（`handler.ts:47` 缺省），`folder.ts:217` 返回明确不可用状态；`FolderDeps`（服务端只读目录 / zip 上传）随 Phase 1 与 folder zip 上传同批落地。
- **验收**：三端浏览器登录后使用 Today/课程/AI 对话/课时生成/笔记/白板/练习/检查/任务/日历与桌面端同等功能——**不含 Build from a folder**（入口保留，操作须给出明确状态说明，不得死按钮/静默失败；文件夹建课按 `AC-CRT-04` 在 M4 / Phase 1 验收）；重启/刷新/重登/升级数据不丢；两台设备并发读写一致；未登录 API 全 401；抓包确认除 Operator 配置的模型服务外无外呼。
- **Cut line**：不做搜索、语音、图像、第三方集成、完整设置页；不做 `FolderDeps` / Build from a folder、`custom` provider、托管式 Usage 页（Phase 1；M4 `AC-CRT-04` / `AC-SET-11` / `AC-SET-12`）；设置页沿用 overlay 现有三节（`AI key` / `Spending` / `Preferences`，可用的真实设置，无假按钮）。

### Phase 1 — 高频缺口与设置完整化
- **范围**：`GET /api/search`（FTS）；服务端备份/恢复（含设置页触发下载、升级前自动备份）；overlay 设置页重组（资料/语言/时区/主题、AI 服务含 `custom` provider（`AC-SET-11`）、真实用量费用（`AC-SET-12`）、集成分区、数据导出/备份/恢复/删除、通知）；**`FolderDeps`（DEV-37 ②）**——浏览器 zip 上传（≤50 MB；500 文件/深度 4；解包防路径穿越/zip bomb）或可选服务端只读目录 `BILIMIND_IMPORT_ROOT` 供 `pick()`，`build()` 用 `child_process.fork` 起 Node 入口运行 `worker/build.cjs`、`stop()` kill 子进程（替换桌面 `folder-host.ts` 的 `dialog + utilityProcess`），folder 建课按 `AC-CRT-04`（M4）验收；`/companion/usage` 接账本；课程离线 HTML 导出（复用 `packages/player`，可选）。
- **Cut line**：语音/图像/研究来源块/第三方 OAuth 仍留待 Phase 2；对应入口按 DEV-35 口径处理（明确“未配置+原因+可重试”，不得静默失效）。

### Phase 2 — 语音、图像与外部集成（取决于决策 2）
- **范围**：`/audio/tts`、`/audio/voices`；`/speech/transcribe|coach|dialogue`；`/blocks/:id/illustration`；`/companion/links/unfurl`、`/companion/imports/youtube`；`/companion/feed` + `/companion/ingest/ics`；Google Drive/Calendar/Classroom、Notion、Moodle 按 Operator 授权逐个接入；**8 类分阶段块按下表启用**（`AC-CRT-13`，M5，P1）。
- **AC 口径（DEV-37 ③）**：`AC-CRT-06` 留在 M2，仅覆盖不依赖外部语音/图像/研究服务的 **19 类**（`ENABLED_TYPES` 22 − `NEEDS_VOICE` 3）；其余 **8 类**（`audio`、`speaking`、`dialogue`、`illustration`、`annotated_media`、`video`、`resource`、`exam`）→ `AC-CRT-13`（M5，P1），随 Phase 2 启用。未配置服务/来源时显示明确原因与重试，不出空块/死块，不伪造音频/图片/视频。
- **8 类块启用条件（verified 现状 → 所需）**：5 类禁用块在 `packages/engine/src/prompts/php.ts` 的原始 prompt 目录中有条目，但被 `DISABLED_TYPES` 剥离（`expand.ts:36`）；core 无对应 payload schema，normaliser 丢弃（`normalise/lesson.ts:95`）、校验拒绝（`rules.ts:66`）。

| 块类型 | 现有状态（verified） | 启用条件（Phase 2） |
|---|---|---|
| `audio` | 在 `ENABLED_TYPES`（Tier B），schema 与 prompt 目录已有；被 `writer.ts:28` `NEEDS_VOICE` 排除（`folder.ts:97` 同） | 服务端 `/audio/tts`、`/audio/voices`（决策 2：Operator 自配 OpenAI 兼容 TTS，或显式同意后使用 Edge TTS / `packages/engine/src/tts-edge.ts`）；端点就绪后从 `NEEDS_VOICE` 放开 `audio` |
| `speaking` | 在 `ENABLED_TYPES`（Tier A），`NEEDS_VOICE` 排除；`useSpeech.ts:224-226` 在浏览器端硬 abort | TTS（同上）+ STT：`/speech/transcribe` 走 Operator 自配 `/audio/transcriptions`，或经显式同意启用浏览器本地 Whisper（模型下载见 §5）；放开 `useSpeech.ts:224-226` 硬禁用；从 `NEEDS_VOICE` 放开 |
| `dialogue` | 在 `ENABLED_TYPES`（Tier A），`NEEDS_VOICE` 排除；`DialogueBlock.vue:66` 调 `/speech/dialogue` | TTS（同上）+ `/speech/dialogue`（文本模型即可，沿用 Operator 自配模型）+ 可选 STT 语音输入；从 `NEEDS_VOICE` 放开 |
| `illustration` | 在 `DISABLED_TYPES`（`blocks.ts:16`）；前端 `IllustrationBlock.vue` + `useIllustration.ts` → `/blocks/:id/illustration` 已就位 | Web 构建启用该类型（payload schema / prompt 目录 / 校验按构建或配置开关放开，桌面默认不变）；实现 `/blocks/:id/illustration` 生成队列（Operator 自配图像生成服务）；结果落 `files/`；无图时以 `alt_text` 完整教学；成本计入账本/上限（每张实费约 $0.0387，`useIllustration.ts:11`） |
| `annotated_media` | 在 `DISABLED_TYPES`；payload 为 `AnnotatedMediaPayload`（`media: ResearchedResource` + `alt_text` + `hotspots`）；仓库无研究阶段——`expand.ts:78-79` 固定返回“found nothing”，`archetypes.ts:56-59` 把 spatial 的 `annotated_media` 降级为 `walkthrough` | 启用类型 + 媒体来源：实现研究阶段（外部检索/抓取校验与许可署名；`AnnotatedMediaBlock.vue` 注明官方来源为 Wikimedia Commons），或由 Operator 自配图像服务/本人资料生成带 `hotspots` 的图片；来源不可用时保持现状降级为 `walkthrough`，不出空块 |
| `video` | 在 `DISABLED_TYPES`；payload 为 `VideoPayload`（`items: ResearchedResource[]`，含 `provider_id` = YouTube videoId、`embeddable`、`start_seconds`）；仓库无研究阶段 | 启用类型 + 来源：实现研究阶段（YouTube Data API 检索并校验 `status.embeddable`——需外部网络与 Operator 授权/API key），或由 Operator 本人提供可嵌入视频链接；未授权时入口保留并显示原因（决策 2 / DEV-33 §9） |
| `resource` | 在 `DISABLED_TYPES`；payload 为 `ResourcePayload`（`items: ResearchedResource[]` + `note`），依赖研究阶段“搜索 → 抓取 URL → 只保留有应答的地址” | 启用类型 + 研究阶段（外部搜索/抓取，SSRF 防护沿用 `publicFetch`）或 Operator 本人提供的链接；与 `video` 同批 |
| `exam` | 在 `DISABLED_TYPES`，但作答/评分基建已就位（`CARRIES_ASSESSMENTS` 含 `exam`、`ExamBlock.vue`、`lessons/grading.ts`、`plannedBlockTypes` 已识别 `exam`）；缺 payload schema / normaliser / 目录条目 | **不依赖外部服务**：补 `exam` payload schema（`intro` / `time_limit_minutes` / `assessment_ids`）、normaliser、prompt 目录条目与 Web 启用开关即可；可与 `illustration` 同批先行启用，验收统一归 `AC-CRT-13`（M5） |

- **Cut line**：每个集成独立开关；未授权时入口保留并显示原因与重试（DEV-33 §9）。YouTube/Notion/Moodle 若 Operator 不授权，则按 DEV-35 决定入口状态（不可假按钮）。8 类块未配置对应服务/来源时不生成空块/死块。

### Phase 3 — 单用户表面与打磨
- **范围**：`/companion/shares/*` 只读分享 + 公开页（恢复 `overlay/shared/pages.ts` 白名单与 `/shared/*`）；课程 logo 上传（`/companion/subjects/:id/logo`）；通知已读（`/notifications/:id/read`）；MCP/Assistants；classes/billing/plan 单用户状态页面（UI 归 @doop/@palette）；持久 `jobs` 表与重启恢复；监控增强。
- **Cut line**：不做多用户真实协作/付款交易（DEV-33 明确单人自用不要求）。

---

## 9. 与 DEV-35 验收口径的潜在冲突（供 @trigger 汇总给 Operator）

1. **“完整还原 bilimind.com 官方托管 Web UI 的全部页面/路由” vs 仓库只有 companion 导出**：`exported/app/pages` 只有 20 个 `/app/*` 路由（含 `ask/new/start` 三个重定向占位）+ `/sandbox`；没有登录/注册、营销/探索、classes、billing、完整 settings 页。按仓库现状，登录页需自建（overlay），classes/billing 等页面不存在。**请 DEV-35 明确验收基线是“bilimind.com 交接当日可访问页面清单”（需 Operator 提供访问/截图）还是“仓库 `exported/` + README Not here 清单”**。
2. **“全部 AI 功能真实可用” vs 现有模型接口仅文本**：`ProviderId` 仅 `deepseek | openrouter | bilimind`（`contracts.ts:59`），`proof/routes.ts:17` 明确拒绝图片，无图像生成/TTS/STT 端点。要满足“真实可用”，DEV-35 必须把这些能力写成“依赖 Operator 配置的模型服务（决策 2）”，不能写成“开箱即用”。
3. **“不能有假按钮/占位/未说明缺失” vs 单人保留 classes/billing/plan/第三方入口**：入口保留与外部服务不可用时的状态需要在验收标准里写成终态（例如：未配置/未授权显示具体原因 + 可重试），而不是隐藏或置灰无说明。
4. **“不向外部发送学习数据” vs 朗读/转写/模型/沙箱**：Edge TTS 会把课文发给 Microsoft；浏览器 Whisper 会从 Hugging Face Hub 下载模型（80–210 MB）；代码沙箱从 `cdn.jsdelivr.net` 下载 Python/SQL 运行时（`README.md:46`）；模型本身会把相关文本发给 Operator 配置的服务。验收标准需要区分“Operator 主动配置的模型服务”与“其他外部依赖”，并逐项开关。
5. **“官方 Web UI 支持的全部课程内容类型” vs core 禁用 5 种 block、writer 排除 3 种**：`blocks.ts:16` 禁用 `illustration/annotated_media/video/resource/exam`；`writer.ts:28` 排除 `audio/speaking/dialogue`。Phase 2 需在 Web 构建启用（或经批准改 core），DEV-35 的验收标准应允许“分阶段启用”，否则 Phase 0/1 无法通过。**已由 DEV-37 裁定（2026-12-23）**：`AC-CRT-06` 留 M2 覆盖 19 类，其余 8 类归 `AC-CRT-13`（M5，P1），逐类启用条件见 §8 Phase 2。
6. **“口语/朗读真实可用” vs 客户端当前硬禁用**：`useSpeech.ts:224-226` 在浏览器端直接 abort 并提示“需要语音转文字服务”；这是仓库现状的功能缺口，不是配置问题，应列入 P0 功能清单。

---

## 10. 主要风险

| 风险 | 等级 | 缓解 |
|---|---|---|
| R1 上游同步：`exported/` 由上游单向导出，改了就丢 | 中 | 规则：不改 `exported/`，只 overlay；CI 增加 `exported/` 变更守卫；新端点对账脚本 |
| R2 API/UI 契约漂移（走选项 B 时极高；A 下低） | 低 | A 下两端同源同码；沿用 vitest + e2e + fake provider（`apps/companion/test/*`） |
| R3 长任务中断：重启丢失进行中的课时生成/构建 | 中 | 现有复位逻辑不丢已保存内容；V1.1 加 `jobs` 表 + 重启提示；升级前备份 |
| R4 未授权访问/数据泄露（单密码暴露公网） | 高 | 强制 HTTPS、强密码、登录限速、会话过期与吊销、备份加密、最小监听地址 |
| R5 外部服务条款/可用性：Edge TTS、Hugging Face、jsdelivr、YouTube、Google/Notion/Moodle | 中 | 决策 2 逐项开关；失败给明确原因与重试；不把外部服务写入主路径依赖 |
| R6 移动端浏览器差异：IndexedDB/print/getDisplayMedia/WebGPU | 中 | `platform/web.ts` 已是既有 floor；@filter 用真机矩阵验收 |
| R7 AGPL-3.0 与商标合规 | 中 | 保留 LICENSE 与仓库历史；设置/关于页提供源码链接；明确“非官方自托管”；不部署 `site/`、`server/free-proxy` |
| R8 未跑基线构建：本轮仅静态阅读 | 低 | 首日先跑 `pnpm install && pnpm test && pnpm --filter @bilimind/companion spa` 确认基线 |

---

## 11. 假设与未知

- **assumed**：bilimind.com 托管版拥有上述全部 hosted-only 端点与页面；仓库不含其源码，UI 形状无法从仓库验证。获取方式：Operator 提供官方页面访问/截图或网络面板记录。
- **assumed**：上游 `bilimind/desktop` 会持续发布，我们的 fork 周期合并；若长期分叉，合并成本上升。
- **inferred**：`exported/` 中由旧 hosted 页面遗留的 `components/workspace/*`、`components/materials/*`、`useAssistant.ts`、`useCourseDraft.ts`、`useArtifacts.ts` 在当前 20 个路由下不可达（未找到引用它们的页面）；若 DEV-35 要求这些界面出现在 `/app` 内，需要额外评估。
- **unknown**：官方 `SearchResponse` 的 scoring/retrieval 细节（类型定义在 `exported/app/types/api.ts`，可照形状实现）；官方 classes/billing 页面结构（不在仓库）。
- **未验证（本轮）**：未执行安装/构建/测试/e2e；所有“可复用”结论基于源码阅读与既有 CI 描述（`.github/workflows/ci.yml`：Node 24、typecheck、test、build、Linux e2e）。
