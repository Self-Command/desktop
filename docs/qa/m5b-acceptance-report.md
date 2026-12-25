# M5 验收报告 B — 语音/图像/8 类块与数据生命周期（DEV-121）

- **日期**：2026-12-25
- **验收人**：@filter（独立验收，未参与实现）
- **验收范围**：`docs/product/bilimind-self-hosted-web-acceptance-criteria.md` 中 M5 标签属于本包的 14 条 AC：`AC-CRT-13`；`AC-AI-12/14/15/16`；`AC-HOST-07/08/09/10`；`AC-DATA-01/02/05`；`AC-HOST-01/11`。
- **验收对象**：**main `fd57b85ce16ee4363f15d3c271ded065042cf805`**（`git log -1`：`test(qa): flip M4-A search guards to the official global search (DEV-99) (#99)`，2026-12-25T01:26Z 检出），加本 PR 仅测试/报告/证据文件（`apps/web/test/m5b-acceptance.test.ts`、`apps/web/test/e2e-m5b.mjs`、`docs/qa/m5b-acceptance-report.md`、`docs/qa/m5-b-evidence/`；产品代码 0 改动）。
- **状态声明**：本报告与测试在分支 `agent/filter/9db168775a08` 提交；全部结论基于本机运行（真实 web host `dist/main.cjs` + 真实 Chromium + 本地 fake provider / 种子数据，无 AI 付费调用、无外网）；**无 CI 证据**（未查询也未等待 GitHub Actions）。M5 Wave 1 并行在办：DEV-120（验收 A）、DEV-122（设计基线）、DEV-123（服务端 A，`in_progress`）、DEV-124（服务端 B，`in_progress`）、DEV-125（UI，`backlog`）——按任务口径**不等实现落地**，当前 main 缺失项如实记失败/部分并标注归属。
- **Q3 口径（Operator 已确认 2026-12-25）**：Operator 自配模型服务**只有读图（视觉）+ 语言大模型**；**TTS / STT / 图像生成均不具备**。视觉相关按「已配置 → 真实可用」验证（本环境无 Operator key，协议层用 fake provider 验证，真实调用记 unknown）；TTS/STT/图像生成按「未配置 + 原因 + 可重试」验收，真实能力记 unknown；不以占位图/假音频/假转写冒充。

| 项 | 值 |
|---|---|
| 验证基线 | main `fd57b85ce16ee4363f15d3c271ded065042cf805`（`git log -1` 与 `origin/main` 一致） |
| 验证分支 | `agent/filter/9db168775a08`（仅新增测试、证据与报告） |
| 构建对象 | `apps/web/dist/main.cjs`（5,228,948 B / 5106 KB）+ `dist/folder-worker.cjs`（5,593,044 B）+ `pnpm --filter @bilimind/web spa` 生成的 SPA（`apiBase=/api`，`apps/companion/spa/200.html`） |
| API 验收套件 | `apps/web/test/m5b-acceptance.test.ts`：**13 passed · 9 expected fail**（22 个用例；9 个 expected fail 即缺口守卫，见 §3） |
| 浏览器 E2E | `apps/web/test/e2e-m5b.mjs`：**39 PASS · 3 XFAIL · 0 FAIL**（真实 host + 真实 Chromium；3 个 XFAIL 为已知缺口守卫） |
| 全 web 套件 | `pnpm --filter @bilimind/web test`：**17 files · 245 passed + 10 expected fail**（含本包 13 passed + 9 expected fail）；`pnpm --filter @bilimind/companion test`：**19 files · 307 passed**；`pnpm --filter @bilimind/web typecheck` 通过 |
| 环境 | Windows 11 Pro for Workstations 10.0.26200 · Node v24.22.2 · pnpm 10.18.1 · Chrome（playwright-core，headless，`channel: chrome`）· 本地 fake provider 与种子数据（零花费、零外网） |
| 外网核对 | 浏览器仅访问实例源（`e2e-m5b.mjs` 断言 0 次外部请求）；API 套件只访问 `127.0.0.1` 的 fake provider；无 `bilimind.com` 出站 |

## 结论

**本包 M5 门槛：未达成（main `fd57b85`）** — 14 条 AC：**通过 3 · 部分通过 3 · 失败 8**（其中 P1 真实服务项按 Q3 记 unknown，见 §5）。

| 判定 | 数量 | AC |
|---|---|---|
| 通过 | 3 | `AC-DATA-01`、`AC-DATA-02`、`AC-HOST-01` |
| 部分通过 | 3 | `AC-AI-16`、`AC-HOST-10`、`AC-DATA-05` |
| 失败 | 8 | `AC-CRT-13`、`AC-AI-12`、`AC-AI-14`、`AC-AI-15`、`AC-HOST-07`、`AC-HOST-08`、`AC-HOST-09`、`AC-HOST-11` |

**通过项（P0 数据面已达标）**
- `AC-DATA-01`：13 类对象（课程/课时/内容块/练习/答案/成绩/笔记/文档/白板/闪卡/聊天记录/文件·附件·录音/设置与偏好）均落自托管数据根（SQLite + `files/`），重启后逐项读回一致（`m5b-acceptance.test.ts`「AC-DATA-01」；DB 行与文件数一并断言）。
- `AC-DATA-02`：对**每一类对象**执行生命周期矩阵——写入 → 同会话读取（页面刷新）→ 关闭浏览器重开 / 新登录 → 退出重新登录 → 重启服务 → 旧版本数据根（`user_version=0`）升级迁移 → 每步后数据、进度、成绩、文档、附件、偏好全部一致；升级产生 `pre-migration-v0-*.db` 快照并置 `user_version=1`。（API：`m5b-acceptance.test.ts`「AC-DATA-02」；浏览器：`e2e-m5b.mjs` 刷新/关浏览器重开/退出重登/重启四步全 PASS。）
- `AC-HOST-01`：桌面 1440×900、平板 768×1024、手机 390×844 三端同一实例看到同一份课程/任务；手机端写入后桌面刷新可见、桌面写入后手机刷新可见；两会话并发写：不同字段互不覆盖、同字段后写胜且两设备读到同一最终值、单行无重复、两端新建任务均保留、课时学习时长累加 120+300=420s、文档并发 Yjs 更新均保留、设置跨端一致。（API：`m5b-acceptance.test.ts`「AC-HOST-01」；浏览器：`e2e-m5b.mjs` 39 项 PASS。）

**主要缺口（详见 §3 缺陷清单）**
- 语音/口语/对话/转写/插图运行时端点全部缺失：`GET /api/audio/voices`、`POST /api/audio/tts`、`POST /api/speech/{transcribe,coach,dialogue}`、`POST /api/blocks/:id/illustration` 在 main 上返回 404 `{"message":"Not found."}`（`speech/transcribe` 的 multipart 请求先被通用 JSON 读取器拒为 400 `That request could not be read.`）→ `AC-AI-12/14/15`、`AC-HOST-07/08/09` 失败。
- 8 类托管内容块无法生成：5 类在 `packages/core/src/blocks.ts:16` 禁用（`illustration/annotated_media/video/resource/exam`），3 类在 `apps/companion/overlay/shell/src/api/lessons/writer.ts:28` 被 `NEEDS_VOICE` 排除（`audio/speaking/dialogue`）；模型返回禁用类型时响应 schema 直接拒绝（课程生成转 `failed`）→ `AC-CRT-13` 失败。渲染侧组件齐全：经 `PATCH /api/nodes/:id` 手工挂载 8 类块后全部在真实课时页渲染、无空白、无「Unknown」、无假图/假音频（`e2e-m5b.mjs`）。
- 未配置态不符合「未配置 + 原因 + 可重试」：音频块点击 Listen 显示 `Not found.`；对话块发送后显示 `Not found.`；插图块只显示 alt 文本、无原因/无重试。仅口语块给出明确 STT 原因与打字兜底。
- 视觉（已配置能力）：对话附件图片以 `image_url` data URI 送达模型并保存回答——协议层验证通过；纯文本模型返回 400 时映射为 `unsupported_capability` + `retryable:true` + `switches → /app/settings?section=keys` + Try again。但**课表图片导入**（`POST /api/companion/ingest/file`）对任何图片无条件 422 `photo_reading_off`，文案仍写「只调用 DeepSeek/OpenRouter 文本模型」→ `AC-AI-16`/`AC-HOST-10` 部分通过。
- `AC-DATA-05`：课程生成（实时 draft/失败原因/重试/不丢已完成结果）、AI 对话（SSE status/delta、失败可重试）、备份/恢复 job（M4-B 已验）通过；录音转写与图片生成两类耗时操作在 main 不存在 → 部分通过。
- `AC-HOST-11`：README「Not here」9 项中 4 项通过（跨设备同步、timetable links、全站搜索、备份）、1 项部分（移动端基础流程通过，完整 AC-DEL-07 留终验）、3 项失败（classes、朗读与口语、零配置 AI 全部能力）、1 项 unknown（Moodle 真实连接）→ 整体失败。

## 1. 验证环境与命令（可复现）

```sh
pnpm install --frozen-lockfile
pnpm --filter @bilimind/web spa            # Nuxt 静态构建 -> apps/companion/spa（apiBase=/api）
pnpm --filter @bilimind/web build          # dist/main.cjs 5228948 B + folder-worker.cjs 5593044 B
pnpm --filter @bilimind/web typecheck      # 通过
pnpm --filter @bilimind/web test           # 17 files, 245 passed + 10 expected fail
pnpm --filter @bilimind/companion test     # 19 files, 307 passed
pnpm --filter @bilimind/web exec vitest run test/m5b-acceptance.test.ts --reporter=verbose   # 13 passed | 9 expected fail (22)
node apps/web/test/e2e-m5b.mjs             # 39 PASS · 3 XFAIL · 0 FAIL；截图/日志写入 docs/qa/m5-b-evidence/
```

- **API 验收套件** `apps/web/test/m5b-acceptance.test.ts`：通过真实 web host（`createWebHost → createApi → SQLite store`）与本地 OpenAI 兼容 fake provider，覆盖 8 类块的目录/生成/禁用类型 schema 拒绝、语音/口语/转写/插图端点探测与缺口守卫、视觉协议（vision 接受 / text-only 明确拒绝+重试 / 课表图片导入拒绝）、13 类对象持久化与存储检查、生命周期矩阵（含 `user_version=0 → 1` 迁移）、耗时操作（课程生成 draft/失败/重试、对话 SSE 失败/重试）、跨设备并发、README「Not here」探针。
- **浏览器 E2E** `apps/web/test/e2e-m5b.mjs`：启动构建产物 `dist/main.cjs`（真实 SPA + 真实 Chromium + 种子样例课程，无 AI provider），驱动桌面 1440×900 / 平板 768×1024 / 手机 390×844：登录→刷新→关浏览器重开→退出重登→重启服务；三端一致与手机/桌面互写；在真实课时页挂载并交互 8 类托管块；Ctrl+K 全站搜索；手机 Today→课程→课时→笔记→设置；0 外网请求、0 未捕获页面错误。
- **XFAIL 约定**：已知缺口用 `XFAIL` 守卫（缺口存在时打印 `XFAIL`，不阻断退出码；缺口修复后转 `PASS (known gap closed)`）。API 侧对应 `it.fails`，能力落地后转 XPASS 并提升为 `it`。
- **证据日志**：`docs/qa/m5-b-evidence/` — `build-env.txt`、`m5b-acceptance-vitest-run.txt`、`e2e-m5b-run.txt`、`web-suite-run.txt`、`companion-suite-run.txt`、`web-typecheck.txt`；截图 9 张（`01-lifecycle-note-desktop.png` … `09-phone-settings.png`）。

## 2. 14 条 AC 判定矩阵

证据约定：`api` = `apps/web/test/m5b-acceptance.test.ts`；`e2e` = `apps/web/test/e2e-m5b.mjs`；`m4b` = `apps/web/test/m4b-acceptance.test.ts` / `docs/qa/m4b-acceptance-report.md`；`m4-gaps` = `apps/web/test/m4-gaps.test.ts`；截图与日志位于 `docs/qa/m5-b-evidence/`。判定：通过 / 部分通过 / 失败。

| AC | 优先级 | 判定 | 证据 | 备注 |
|---|---|---|---|---|
| AC-CRT-13 | P1 | **失败** | `api`（当前目录：`DISABLED_TYPES = illustration/annotated_media/video/resource/exam`、`NEEDS_VOICE = audio/speaking/dialogue`；生成课时返回 3 类语音块 → 被过滤，只保留 explainer/diagram/analogy 且 payload 非空；返回禁用类型 → 响应 schema 拒绝、node `failed`；2 条 `it.fails` 守卫等 DEV-123）；`e2e`（用手工挂载的 8 类块打开真实课时页：全部渲染、非空白、无 Unknown、无假图/假音频；`#block-*` 逐个断言；截图 05） | 8 类**渲染**组件齐全且不产生假资产；但**生成**全部缺失（5 禁用 + 3 `NEEDS_VOICE`），且未配置时无明确原因/重试 → 失败。归属 DEV-123（启用与端点）+ DEV-125（未配置态） |
| AC-AI-12 | P1 | **失败** | `api`（`POST /api/blocks/1/illustration` 404 `{"message":"Not found."}`；`it.fails` 守卫要求 owner 得到 `ready/generating/unavailable(reason+message)` 或明确 unconfigured 错误）；`e2e`（插图块只渲染 alt 文本「A verb splits into essere and avere.」，0 张 `<img>`，无原因/无重试 → XFAIL） | 图像生成服务未配置（Q3）且端点缺失、`illustration` 类型禁用；「未配置 + 原因 + 可重试」也未实现。真实图像服务记 unknown（U-2） |
| AC-AI-14 | P1 | **失败** | `api`（`GET /api/audio/voices`、`POST /api/audio/tts`、`POST /api/speech/dialogue` 均 404；`it.fails` 守卫 4 条）；`e2e`（音频块点 Listen → 块内出现 `Not found.`，无原因/重试 → XFAIL；对话块发送 → `Not found.` → XFAIL；口语块点 Speak → 明确提示「Speaking practice needs a speech-to-text service, and BiliMind's DeepSeek and OpenRouter keys don't include one… or type your reply.」PASS） | TTS/STT 未配置（Q3）且端点缺失、3 类语音块被 writer 排除；仅口语块的 STT 不可用说明达标。真实 TTS/STT 服务记 unknown（U-2） |
| AC-AI-15 | P1 | **失败** | `api`（`POST /api/speech/transcribe` 返回 400 `{"message":"That request could not be read."}`（multipart 先被通用 JSON 读取器拒绝，无 early 路由）；`it.fails` 守卫要求 200 `{text}` 或显式 unconfigured `retryable` 错误）；代码对照：`exported/app/companion/platform/web.ts:84` `transcribe:false`、`companion/transcribe/index.ts` 桌面专用 | Web 端无录音转写链路（无端点、无浏览器本地 Whisper 开关、无进度/重试）；`useSpeech.startRecording` 在浏览器端直接 abort 并给出原因。真实 STT 服务记 unknown（U-2） |
| AC-AI-16 | P1 | **部分通过** | `api`（视觉模型：上传图片作为对话附件 → provider 收到 `content` 数组含 `image_url` = `data:image/png;base64,…`，回答落线程且可读回；纯文本模型返回 400 → SSE `error` 事件 `category:'unsupported_capability', retryable:true, capability:'image', switch:{route:'/app/settings?section=keys'}`，消息含「can't read images / Switch to a model / Try again」，切换后重试成功；课表图片 `POST /api/companion/ingest/file` → 422 `photo_reading_off`，文案仍称只调用文本模型；`it.fails` 守卫要求视觉 provider 下导入成功） | **图片理解/基于图片问答**：协议与保存通过（真实 Operator 视觉模型调用记 unknown，U-1）。**图片内容导入**：课表照片导入无条件拒绝（D-M5B-2）→ 部分通过 |
| AC-HOST-07 | P1 | **失败** | 同 `AC-AI-14`（`api` 端点 404 + `e2e` 音频/对话 `Not found.`；口语块原因文案 PASS） | 语音/口语未真实可用、结果无法保存；归属 DEV-123/DEV-125 |
| AC-HOST-08 | P1 | **失败** | 同 `AC-AI-12`（端点 404、类型禁用、e2e 插图无原因/无重试） | 图像生成/插图未真实可用；归属 DEV-123/DEV-125 |
| AC-HOST-09 | P1 | **失败** | 同 `AC-AI-15`（端点 400/无 early 路由、`transcribe:false`） | 转写/语音输入未真实可用；归属 DEV-123/DEV-125 |
| AC-HOST-10 | P1 | **部分通过** | 同 `AC-AI-16`（图片对话理解协议通过；课表图片导入失败；音频/视频理解取决于 provider 能力，当前配置无音频/视频支持） | 归属 DEV-123（视觉/多模态接入） |
| AC-DATA-01 | P0 | **通过** | `api`（`seedAll` 写入 13 类对象 → 重启 host → `assertAll` 逐项读回：课程、课时、内容块、练习、答案、成绩=100/passed、笔记+文档更新、白板+文档更新、标注、闪卡+复习日志、聊天线程 2 条消息、图片/节点附件/录音条目与字节 sha 一致、资料/姓名/语言/偏好；SQLite 表计数：records course/node/block/assessment/attempt/annotation/attachment、rows、card_reviews、threads、messages、item_updates、meta user；`files/` ≥3 个文件） | 对象清单逐类有证据；录音条目由真实上传+客户端同款 `PATCH kind:'recording'` 生成（Web 录音转写缺失见 AI-15） |
| AC-DATA-02 | P0 | **通过** | `api`（同一份 13 类对象集合依次经：写入后读取 → 新登录（模拟浏览器重开）→ logout 后 401 再登录 → 重启服务 → `PRAGMA user_version=0` 后启动触发 v0→1 迁移，每步 `assertAll` 全通过；迁移快照 `pre-migration-v0-*.db` 存在、live `user_version=1`、日志 `migration/schema/ok 0→1`）；`e2e`（页面刷新保留笔记；关浏览器新 context 重登后 Today/笔记仍在；UI 退出→重新登录仍在；杀进程重启 host 后仍在；截图 01） | 生命周期矩阵按「每类对象」覆盖；升级迁移用旧版本数据根模拟（真实旧版二进制未跑） |
| AC-DATA-05 | P0 | **部分通过** | `api`（课程生成：202 expand 后轮询可见 `queued/generating` 与 `draft`（note/thinking/部分 blocks），完成后 `ready` 且 blocks 完整；失败写入 → `status:'failed'` + `failure_reason`，重试 202 → `ready`，已完成课时不受影响；AI 对话：SSE `start/delta/done`，provider 500 → `error` 事件 `retryable:true`，重试成功并落线程；`it.fails` 守卫转写/插图耗时操作）；`m4b`（backup/restore/delete job 的 `state/phase/progress.percent/error/retry` 已在 M4-B 验收与全 web 套件中通过） | 现有耗时操作进度/失败/重试达标；**录音转写、图片生成**两类操作在 main 不存在（D-M5B-4）→ 部分通过 |
| AC-HOST-01 | P0 | **通过** | `api`（两登录会话并发：字段级 PATCH `title`/`pinned` 互不覆盖；同字段并发后写胜、单行、双端同值（R4 裁定）；并发新建任务均保留无重复；课时时长 120+300=420s 且状态共享；同页并发 Yjs 更新双端均保留，第三会话读到同一文档；偏好 `locale` 跨端一致；`changes?since=` 双端均返回新截止日期）；`e2e`（三端视口看到同一课程/任务；手机 session 写任务→桌面 reload 可见；桌面 session 写任务→手机 reload 可见；0 外网、0 未捕获错误；截图 02–04） | 同实例跨设备一致性达标；并发按 DEV-76 R4 口径（字段级合并、同字段到达序后写胜、文档 CRDT）判定 |
| AC-HOST-11 | P0 | **失败** | 9 项逐条证据见 §4（`api` HOST-11 probe、`e2e` Ctrl+K 搜索与手机流、`m4b`、`m4-gaps`、代码对照） | 4 通过 · 1 部分 · 3 失败 · 1 unknown → 未达到「9 项无缺项、无占位」 |

## 3. 缺陷清单（只报不修；按 Bug 流程供 @trigger 路由）

> 复现环境统一为：Windows 11 / Node v24.22.2 / main `fd57b85` / `node apps/web/test/e2e-m5b.mjs` 或 `pnpm --filter @bilimind/web exec vitest run test/m5b-acceptance.test.ts`；无外网、无付费调用。以下缺陷均**不修改产品代码**，测试侧以 `it.fails` / `XFAIL` 守卫等待修复。

**D-M5B-1（P1，归属 @valve DEV-123）— 语音/转写/插图运行时端点全部缺失，返回裸 404**
- **期望**：AC-AI-12/14/15：配置了对应能力的 Operator 自配服务时端点真实工作（TTS 返回可播放音频、STT 返回转写、插图返回 ready/generating/unavailable）；未配置时返回明确「未配置 + 原因 + 可重试」错误（JSON 含 `message`/`retryable` 或 `state:'unavailable'` + `reason`/`message`），不使用假音频/假图。
- **实际（verified）**：`GET /api/audio/voices`、`POST /api/audio/tts`、`POST /api/speech/coach`、`POST /api/speech/dialogue`、`POST /api/blocks/:id/illustration` → `404 {"message":"Not found."}`；`POST /api/speech/transcribe`（multipart）→ `400 {"message":"That request could not be read."}`（无 early 路由，multipart 先被通用 JSON 读取器拒绝）。
- **复现**：`m5b-acceptance.test.ts`「probe on current main: every runtime endpoint answers 404」；`e2e-m5b.mjs` 音频/对话交互（截图 05）。
- **附带影响**：`AC-CRT-13` 的 `audio/speaking/dialogue` 被 `writer.ts:28 NEEDS_VOICE` 排除（`m5b-acceptance.test.ts`「generation on main filters the three voice types…」）；`illustration/annotated_media/video/resource/exam` 在 `packages/core/src/blocks.ts:16` 禁用，模型返回时响应 schema 拒绝（同一套件「a reply naming a disabled type is refused…」）。

**D-M5B-2（P1，归属 @valve DEV-123）— 课表图片导入无条件按「纯文本模型」拒绝**
- **期望**：AC-AI-16：多模态 provider 下真实返回基于图片内容的导入结果（如课表照片）；文本模型下明确拒绝并说明原因。
- **实际（verified）**：`POST /api/companion/ingest/file` 对任意 `image/*` 返回 `422 {"message":"Reading a photo needs a vision model, and BiliMind only calls the text models on your DeepSeek or OpenRouter key. …","reason":"photo_reading_off"}`（`proof/routes.ts:20,51` 硬编码）；Web 入口 `PhotoImport.vue` 只接受 `application/pdf`。Q3 已确认 Operator 具备视觉能力——该拒绝文案与能力前提均不成立。
- **复现**：`m5b-acceptance.test.ts`「timetable photo import refuses every image with a text-only wording…」+ `it.fails` 守卫「timetable photo import accepts an image when a vision-capable provider is configured」。

**D-M5B-3（P1，归属 @palette DEV-125）— 未配置态 UI 为裸 `Not found.` 或静默 alt 文本，缺少原因与重试**
- **期望**：AC-CRT-13 / AC-AI-12 / AC-AI-14：未配置或模型不支持时显示明确原因，并提供重试（不伪造结果）。
- **实际（verified，截图 05）**：
  - 音频块点 `Listen` → 块内显示 `Not found. The transcript is below. …`（无原因、无重试）；
  - 对话块点 `Start the conversation` → 输入并 `Send` → 显示 `Not found.`；
  - 插图块仅显示 alt 文本 `A verb splits into essere and avere.`（无「为什么没有图」、无重试按钮，`useIllustration` 把 404 归为 `not_owner` 且 `message=null`）；
  - 口语块点 `Speak` → 明确原因 + 打字兜底（**达标项**，无独立重试按钮）。
- **复现**：`e2e-m5b.mjs` 三条 XFAIL；`m5b-acceptance.test.ts` 对应 `it.fails`。

**D-M5B-4（P1，归属 @valve DEV-123 / @palette DEV-125）— 转写与图片生成无耗时操作进度/重试**
- **期望**：AC-DATA-05 覆盖「录音转写、图片生成」等耗时操作：真实进度/处理中、失败明确原因、可重试、已完成结果不丢。
- **实际（verified）**：两类操作在 main 无端点（见 D-M5B-1），无任务进度、失败与重试状态可触发；`m5b-acceptance.test.ts`「AC-DATA-05 gap: transcription and illustration operations report progress and allow retry」为 expected fail 守卫。

**D-M5B-5（P0 项内缺口 / 归属 @valve DEV-124 + @palette DEV-125）— classes/分享后端与页面缺失**
- **期望**：AC-HOST-11 第 3 项 classes（AC-SU-09/AC-SRC-08）：官方 classes/小组/教师端/机构/Team 页面与入口存在，显示真实单用户状态。
- **实际（verified）**：`POST /api/companion/subjects/:id/share`（课程主页 `CompanionClassPanel` 的 Invite 调用 `/companion/subjects/:id/share`）→ `404 {"message":"Not found."}`；构建产物页面清单无 `/app/class/*` 路由（`overlay/app/pages` 仅 connect/courses/d/notion/settings/tasks/login）；课程主页仅保留单用户 class 面板文案。→ `m5b-acceptance.test.ts`「AC-HOST-11 … the classes/share surface does not」。

## 4. AC-HOST-11 — README "Not here" 9 项逐条核对表

README.md L51–55 原文：*"These are on bilimind.com, the hosted version: sync across devices, mobile, classes, Moodle, timetable links, narration and speaking practice, search across everything, backups, and AI with no setup."*

| # | 项（README 原文） | 判定 | 证据 |
|---|---|---|---|
| 1 | sync across devices（AC-HOST-01） | **通过** | `m5b-acceptance.test.ts`「AC-HOST-01」+ `e2e-m5b.mjs` 三端视口/互写（39 PASS） |
| 2 | mobile（AC-DEL-07 完整流程） | **部分** | `e2e-m5b.mjs` 手机 390×844：Today → 课程 → 课时 → 笔记 → 设置均可打开，Today/设置无横向溢出（截图 07–09）；完整端到端 AC-DEL-07 属最终交付审计，本轮不覆盖（U-3） |
| 3 | classes（AC-SU-09/AC-SRC-08） | **失败** | 见 D-M5B-5：`POST /api/companion/subjects/:id/share` 404、无 `/app/class/*` 路由；仅课程主页单用户 class 面板（DEV-120/DEV-124/DEV-125） |
| 4 | Moodle（AC-SRC-08/AC-HOST-05） | **unknown** | 代码对照（verified by read）：Integrations 含 Moodle 条目，`overlay/shell/src/api/integrations/api.ts:87-90` 同步返回 `not_configured`「Moodle sign-in is not set up on this instance…」；无真实 Moodle 账号/后端连接（U-4，P1 获取方式：Operator 提供 Moodle key/SSO 并接入后端；M4-A U-1/U-3 同口径） |
| 5 | timetable links（日历链接导入课表，AC-SRC-08/AC-PLN） | **通过** | `m5b-acceptance.test.ts`「AC-HOST-11」：`POST /api/companion/ingest/ics` → 200，生成课程 `M5B Maths` 与 `kind:'ics'` 连接；`m4-gaps.test.ts:800-1080` 覆盖多事件/重复导入幂等/更新/网络源（全套件通过） |
| 6 | narration and speaking practice（AC-AI-14） | **失败** | 见 D-M5B-1/D-M5B-3；`AC-AI-14`/`AC-HOST-07` 失败 |
| 7 | search across everything（AC-SRC-01..03） | **通过** | `e2e-m5b.mjs`：`Ctrl+K` 打开 `Search` 对话框，输入 `memory` 返回 10 条命中（截图 06）；`m5b-acceptance.test.ts`：`GET /api/search?q=memory` 200，四组 `courses/lessons/content/materials`；PR #99 已将 M4-A 搜索守卫转正 |
| 8 | backups（AC-EXP-04..06） | **通过** | `m4b` 全链路（备份 zip/恢复/删除/迁移）已通过并在全 web 套件中运行；`m5b-acceptance.test.ts` HOST-11 探针确认 `POST /api/data/backup` → 202 job；`docs/qa/m4b-acceptance-report.md` |
| 9 | AI with no setup（自托管等价：自配模型服务完成全部 AI 功能，AC-AI-19/AC-SET-03） | **失败** | 自配 provider（自定义/DeepSeek）下文本对话、课程生成、判分、视觉图片问答协议与保存验证通过（`m5b-acceptance.test.ts`、M2-B、M4-B）；但 TTS/STT/图像生成全部缺席（D-M5B-1）→ 不能称为「全部 AI 功能」 |

## 5. unknown 与未执行项（获取方式）

- **U-1 真实视觉 provider 调用（AC-AI-16 / AC-HOST-10）**：本轮用本地 fake provider 验证协议（`image_url` data URI 送达、回答保存、纯文本模型拒绝与重试），**未调用 Operator 真实多模态服务**（本环境无 Operator key，遵守零花费）。获取方式：Operator 在 Settings → AI keys 配置其具备读图能力的模型服务后，用同一附件流程（上传图片 → 对话提问）复跑；若真实模型拒绝图片，走 `unsupported_capability` 分支即可判 `AC-AI-16` 真实服务面。
- **U-2 真实 TTS / STT / 图像生成（AC-AI-12/14/15、HOST-07/08/09）**：Operator 已确认当前自配服务不具备这三项能力；本轮按 Q3「未配置 + 原因 + 可重试」验收，实际未达标（D-M5B-1/D-M5B-3）。获取方式：Operator 配置具备 TTS/STT/图像生成的模型服务，或明确批准使用 Edge TTS/本地 Whisper（决策 2）；待 DEV-123 落地后按配置路径复验，真实能力面在此之前记 unknown。
- **U-3 AC-DEL-07 手机完整端到端流程**：属最终交付审计（AC-DEL-01..13 另行立项），本轮只提供手机基础流程证据（§4 #2）。
- **U-4 Moodle / Classroom 等真实第三方连接（AC-HOST-11 #4）**：需 Operator 本人账号/授权与后端接入；获取方式同 M4-A U-1/U-3。
- **U-5 并发「同字段后写胜」的 R4 裁定**：`AC-HOST-01` 按 DEV-76 R4 口径判通过（不同字段不覆盖、同字段到达序后写胜、文档 CRDT 合并）；该口径在验收标准中标注「Operator 待确认」，未在本包内重新裁定。

## 6. 证据索引

- **报告与测试**：`docs/qa/m5b-acceptance-report.md`、`apps/web/test/m5b-acceptance.test.ts`、`apps/web/test/e2e-m5b.mjs`
- **日志**（`docs/qa/m5-b-evidence/`）：
  - `build-env.txt`：基线 SHA、Node/pnpm 版本、构建产物字节数
  - `m5b-acceptance-vitest-run.txt`：13 passed | 9 expected fail（22）
  - `e2e-m5b-run.txt`：39 PASS · 3 XFAIL · 0 FAIL
  - `web-suite-run.txt`：17 files · 245 passed + 10 expected fail
  - `companion-suite-run.txt`：19 files · 307 passed
  - `web-typecheck.txt`：通过
- **截图**（`docs/qa/m5-b-evidence/`）：`01-lifecycle-note-desktop.png`、`02-host01-desktop-today.png`、`03-host01-tablet-today.png`、`04-host01-phone-today.png`、`05-hosted-blocks-lesson.png`、`06-search-desktop.png`、`07-phone-lesson.png`、`08-phone-note.png`、`09-phone-settings.png`
- **可复核断言位置**（`apps/web/test/m5b-acceptance.test.ts`）：AC-CRT-13（目录/生成/禁用类型拒绝/2 条 gap 守卫）、端点探测与 5 条未配置契约 gap 守卫、AC-AI-16（视觉 / text-only / 导入拒绝 / gap）、AC-DATA-01/02（`seedAll` + `assertAll` + DB/文件检查 + 迁移）、AC-HOST-11 探针、AC-DATA-05（课程 draft/失败/重试、对话 SSE、gap）、AC-HOST-01（并发/跨端）。

## 7. 复验触发条件

1. **DEV-123 落地后**：把 9 条 `it.fails` 守卫转正为 `it`（端点未配置错误形状、8 类块生成、课表图片视觉导入、转写/插图进度重试），复跑 `m5b-acceptance.test.ts`；同时把 `e2e-m5b.mjs` 三条 XFAIL 守卫复验（音频/对话/插图的未配置原因+重试或真实能力）。
2. **DEV-125 落地后**：复验未配置态 UI（原因 + 重试）与移动端完整流程（AC-DEL-07 终验）。
3. **DEV-124 落地后**：复验 classes/分享（`POST /api/companion/subjects/:id/share`、`/app/class/*`、未授权拒绝）以推进 `AC-HOST-11` #3。
4. **Operator 配置视觉模型后**：补充 U-1 真实调用证据。
