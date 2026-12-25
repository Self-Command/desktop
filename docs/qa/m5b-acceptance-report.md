# M5 验收报告 B — 语音/图像/8 类块与数据生命周期（DEV-121）

- **日期**：2026-12-25（**round 3 / final**；round 1/2 见 §0）
- **验收人**：@filter（独立验收，未参与实现）
- **验收范围**：`docs/product/bilimind-self-hosted-web-acceptance-criteria.md` 中 M5 标签属于本包的 14 条 AC：`AC-CRT-13`；`AC-AI-12/14/15/16`；`AC-HOST-07/08/09/10`；`AC-DATA-01/02/05`；`AC-HOST-01/11`。
- **验收对象（round 3）**：**main `bd425816781a0f1238c67485a85727dbd39ad45d`**（`≥ 50f28c2b`；含 DEV-123 `a7f6c57`、DEV-124 `3f76c28`、DEV-125 `50f28c2b`，以及其后 DEV-139 `167e0a5`、DEV-140 `bd42581`），并在合并 main `8abf737`（DEV-120 终验 PR #126 + ADR-010/M4-A 文档，仅测试/文档、产品代码不变）后复跑 `e2e-m5a.mjs`；加本 PR 仅测试/报告/证据文件（`apps/web/test/m5b-acceptance.test.ts`、`apps/web/test/e2e-m5b.mjs`、`apps/web/test/e2e-m4-settings.mjs`、`docs/qa/m5b-acceptance-report.md`、`docs/qa/m5-b-evidence/round3-*` 与截图 01–19；`e2e-m5a.mjs` 保留 main 的 DEV-120 终验 final 版；产品代码 0 改动）。
- **状态声明**：本报告与测试在分支 `agent/filter/dev-121-m5b-final` 提交（已 `git merge origin/main` 至 `8abf737`，`e2e-m5a.mjs` 冲突保留 main 版本）；全部结论基于本机运行（真实 web host `dist/main.cjs` + 真实 Chromium + 本地 fake provider / 种子数据，无 AI 付费调用、无外网）；**无 CI 证据**（未查询也未等待 GitHub Actions）。E2E 脚本串行执行。
- **Q3 / ADR-009 口径（权威）**：`docs/adrs/009-q3-capability-boundary-m5-acceptance.md` — Operator 自配模型服务**只有读图（视觉）+ 语言大模型**；**TTS / STT / 图像生成均不具备**。视觉按「已配置 → 真实可用」验证（本环境无 Operator key：协议/UI 层用 fake provider，真实调用记 unknown）；TTS/STT/图像生成按「**未配置 + 原因 + 可重试**」验收，真实能力记 unknown，**不判「真实可用」**，不以占位图/假音频/假转写冒充。
- **范围外（本单不判定）**：DEV-134（转写结果编辑入口）、DEV-138（Speaking/Dialogue 关闭态 P3 文案）；`AC-DEL-01..13`（最终交付审计，含 AC-DEL-07 手机完整流程）。

| 项 | 值 |
|---|---|
| 验证基线（round 3） | 产品代码/验收基线 `bd425816781a0f1238c67485a85727dbd39ad45d`；合并同步 `8abf737`（DEV-120 终验仅测试/文档）后复跑 `e2e-m5a.mjs` |
| 验证分支 | `agent/filter/dev-121-m5b-final`（仅测试、证据与报告） |
| 构建对象 | `apps/web/dist/main.cjs`（5,353,355 B / 5228 KB）+ `dist/folder-worker.cjs`（5,598,482 B）+ `pnpm --filter @bilimind/web spa` 生成的 SPA（`apiBase=/api`） |
| API 验收套件 | `apps/web/test/m5b-acceptance.test.ts`：**22 passed · 0 expected fail**（含 AC-AI-15 转写持久化/搜索/重新转写、AC-HOST-11 分享链接全生命周期） |
| 浏览器 E2E（本包） | `apps/web/test/e2e-m5b.mjs`：**76 PASS · 0 FAIL · 0 XFAIL**（round 2 的 3 条 XFAIL 已全部转正；含未配置态、能力设置、分享页、fake provider 已配置路径） |
| 关联 E2E | `apps/web/test/e2e-m4-settings.mjs`：**80 PASS · 0 FAIL**（`Plan & billing` 守卫测试债已修）；`apps/web/test/e2e-m5a.mjs`：**68 PASS · 0 FAIL · 0 XFAIL**（main 的 DEV-120 终验 final 版，PR #126 `b63832f`；4 条首轮 XFAIL 转正 + 2 条按 DEV-122 D4 边界改为正向 check，`:311` 竞态修复；在合并后 `8abf737` 上复跑） |
| 全 web 套件 | `pnpm --filter @bilimind/web test`：**21 files · 319 passed**（0 expected fail）；`pnpm --filter @bilimind/companion test`：**20 files · 317 passed**；`pnpm --filter @bilimind/web typecheck` 通过 |
| 环境 | Windows 11 Pro for Workstations 10.0.26200 · Node v24.22.2 · pnpm 10.18.1 · Chrome（playwright-core，headless，`channel: chrome`，fake microphone + clipboard-write）· 本地 fake provider（`/chat/completions`、`/audio/speech`、`/audio/transcriptions`、`/images/generations`） |
| 外网核对 | 浏览器仅访问实例源（`e2e-m5b.mjs` 断言 0 次外部请求）；API 套件只访问 `127.0.0.1` 的 fake provider；无 `bilimind.com` 出站 |

## 0. 轮次记录

| 轮次 | 基线 main | 变化 | 结果 |
|---|---|---|---|
| round 1 | `fd57b85` | 首轮验收（M5 Wave 1 并行，未等实现） | 通过 3 · 部分通过 3 · 失败 8；报告 PR #102（`13cf06e`） |
| round 2 | `a7f6c57` | DEV-123 合入 | 通过 5 · 部分通过 8 · 失败 1；9 条 `it.fails` 转正；3 XFAIL 等 DEV-125；报告 PR #109（`f538420`） |
| **round 3（final）** | **`bd42581`**（合并 `8abf737`） | **DEV-124 + DEV-125 合入**（分享/公开页/单用户数据；能力设置页、块未配置态「原因 + Try again + 设置链接」、`/app/class/[id]`、`/shared/[code]`、`/join/[code]`、Transcript「Transcribe again」、Plan & billing 单用户行）；测试债清理；合并 main 后 `e2e-m5a.mjs` 采用 DEV-120 终验 final 版（ADR-010/M4-A 文档同期入 main；产品代码不变） | **通过 13 · 部分通过 1（AC-HOST-11）· 失败 0**；真实外部服务 unknown（U-1/U-2/U-4）；3 XFAIL 全转正；D-M5B-1..5 全部关闭 |

## 结论

**本包 M5 门槛：达成（按 ADR-009 能力边界；main `bd42581`）** — 14 条 AC：**通过 13 · 部分通过 1（`AC-HOST-11`）· 失败 0 · 无未关闭缺陷**。
- 其中 **5 条 P1（`AC-AI-12/14/15`、`AC-HOST-08/09`）的真实 TTS/STT/图像生成能力按 ADR-009 记 unknown**（获取方式见 §5 U-2）——它们的「未配置 + 原因 + 可重试」口径全部通过，已配置路径以 fake provider 验证；**不声称「真实可用」**。
- **视觉（`AC-AI-16`、`AC-HOST-10`）**：协议与 UI 全链路通过（fake 视觉 provider：对话 `image_url`、课表照片导入、照片资料建课、文本模型/关视觉拒绝、选择器接受图片）；Operator 真实视觉调用记 unknown（U-1）。
- **`AC-HOST-11` 仍为部分通过**：9 项中 6 项通过（#3 classes 按 DEV-120 终验 / DEV-122 D4 口径通过；DEV-120 已 `done`）、1 项部分（#2 mobile 完整流程属最终交付审计 AC-DEL-07）、2 项 unknown（#4 Moodle 真实连接 U-4；#9 零配置 AI「全部 AI 功能」按 ADR-009 能力边界记 unknown）。**无本包缺陷遗留**。

| 判定 | 数量 | AC |
|---|---|---|
| 通过 | 13 | `AC-CRT-13`、`AC-AI-12`*、`AC-AI-14`*、`AC-AI-15`*、`AC-AI-16`†、`AC-HOST-07`*、`AC-HOST-08`*、`AC-HOST-09`*、`AC-HOST-10`†、`AC-DATA-01`、`AC-DATA-02`、`AC-DATA-05`、`AC-HOST-01` |
| 部分通过 | 1 | `AC-HOST-11`（9 项：6 通过 · 1 部分 · 2 unknown） |
| 失败 | 0 | — |
| 真实服务 unknown | — | `*` 真实 TTS/STT/图像生成未配置（U-2，ADR-009）；`†` 真实 Operator 视觉调用（U-1） |

**本轮（DEV-125 / final）关闭与被取代**
- **D-M5B-3 已关闭（DEV-125）**：音频/口语/对话/插图未配置态现为「原因 + Try again + 设置链接」，无 Listen/Speak 死按钮、门控期零 `audio/tts`、`speech/transcribe`、`blocks/:id/illustration` 请求；Try again 重新读取能力（仍关闭时提示「Still not set up here. Change it in Settings, then try again.」；能力改为可用后无需刷新即出现官方控件/出图）；能力设置页（Settings → API keys → AI capabilities，4 行 `[data-capability]`，开关真实写 `PUT /api/capabilities`）实测通过。`e2e-m5b.mjs` 3 条 XFAIL 全部转正为 PASS，0 XFAIL。
- **D-M5B-5 已关闭（DEV-124 + DEV-125）**：课程菜单 `Invite coursemates` 真实创建只读分享链接并提示复制；`/shared/<code>` 未登录只读可读（课程/主题/文件/日期，无编辑控件）；`/join/<code>` 单用户提示 + 只读课程；未知/轮换/关闭后的 code 立即拒绝；`/app/class/<id>` 为诚实单用户落地页（Classes are hosted）；Plan & billing 以文案说明 hosted 升级包不适用且无购买控件。API：`POST /companion/subjects/:id/share` 200、`GET /api/public/shares/:code` 匿名 200、rotate/revoke/join 403 等由 `m5b-acceptance.test.ts` 断言。
- **测试债清理（DEV-125 复验清单）**：`e2e-m4-settings.mjs:798` 改为只查购买控件与价格（新文案「Upgrades and credit packs」不再误命中 `/Upgrade/i`）；`e2e-m5a.mjs` 本分支早期的 4 条 XPASS 转正 + `:311` 等待改动已由 **DEV-120 终验 final 版（PR #126 `b63832f`，已合入 main）** 取代——合并时丢弃分支旧改动、保留 main 版本，并在合并后复跑 **68 PASS · 0 FAIL · 0 XFAIL**（4 条首轮 XFAIL 转正 + 2 条按 DEV-122 D4 边界改为正向 check；DEV-120 已 `done`）。

**round 2 观察项裁定**
- **O-1（口语/角色扮演结果未服务端持久化）→ 不构成 AC-AI-14 缺口**。依据：`AC-AI-14` 的限定语是「官方支持范围内」；官方导出的 `exported/app/components/blocks/SpeakingBlock.vue` 与 `DialogueBlock.vue` 同样把尝试/对话轮次保存在组件会话内（无服务端持久化端点或调用），自托管行为与官方 Web UI 一致（verified by code read + E2E）。记为**产品增强候选**：若 Operator/`@wire` 希望跨刷新保存口语尝试或对话记录，另立后继单（归属 @wire 定范围、@valve/@palette 实现），不阻塞本包。
- **O-2（课时内未单独提示被省略的语音块）→ 不构成 AC-CRT-13 缺口**。依据：DEV-125 已在 Settings → AI capabilities 展示每项能力状态与提示（如「Lessons show their script instead of audio.」），且已有托管块在未配置时显示原因 + Try again + 设置链接；writer 在不生成语音块时不产生空块/死块、不伪造音频（`m5b-acceptance.test.ts` 文本服务过滤测试 + E2E 零门控请求）。记为非阻塞 UX 观察（可选并入 DEV-138 文案小单，归属 @palette / @wire 口径）。

## 1. 验证环境与命令（round 3，可复现）

```sh
pnpm install --frozen-lockfile
node apps/companion/scripts/merge.mjs          # 刷新 merged/ 生成树
pnpm --filter @bilimind/web spa                # Nuxt 静态构建 -> apps/companion/spa（apiBase=/api）
pnpm --filter @bilimind/web build              # dist/main.cjs 5353355 B + folder-worker.cjs 5598482 B
pnpm --filter @bilimind/web typecheck          # 通过
pnpm --filter @bilimind/web test               # 21 files, 319 passed (0 expected fail)
pnpm --filter @bilimind/companion test         # 20 files, 317 passed
pnpm --filter @bilimind/web exec vitest run test/m5b-acceptance.test.ts --reporter=verbose   # 22 passed (0 expected fail)
node apps/web/test/e2e-m5b.mjs                 # 76 PASS · 0 FAIL · 0 XFAIL
node apps/web/test/e2e-m4-settings.mjs         # 80 PASS · 0 FAIL
node apps/web/test/e2e-m5a.mjs                 # 68 PASS · 0 FAIL · 0 XFAIL（main 的 DEV-120 终验 final 版；合并后 8abf737 上复跑）
```

- **执行备注**：E2E 脚本串行执行；合并 main `8abf737` 后在当前 head 单独复跑 `e2e-m5a.mjs` = 68 PASS · 0 FAIL · 0 XFAIL（日志 `round3-e2e-m5a-run.txt`）。**测试侧新增证据**：AC-AI-15 转写保存/搜索/重新转写（API + 浏览器）、AC-HOST-11 分享链接全生命周期（API + 浏览器）、DEV-125 未配置/配置两态 UI（`e2e-m5b.mjs` 未配置段 + `configured-ui` 段）。
- **API 验收套件** `apps/web/test/m5b-acceptance.test.ts`（22 条，全为 `it`）：Web 宿主块目录与门控（exam/illustration 启用，research 3 类关闭；语音块按 TTS/STT 门控）、端点契约探针、TTS/STT/coach/dialogue/illustration 未配置与配置后路径、视觉（对话 + 课表照片导入 + 关闭拒绝）、AC-DATA-01/02 全对象矩阵与 v2 迁移、AC-DATA-05（课程 draft/失败/重试、对话 SSE、转写一次性缓存 + 插图失败/重试）、**AC-AI-15 转写写入录音条目 `meta.transcript` + `preview` → 搜索命中 → 新音频重新转写替换 → 旧短语不再命中**、AC-HOST-01 并发/跨端、**AC-HOST-11 分享：`POST /share` → 匿名 public card → join 403 → rotate 旧链失效 → revoke 新链失效 → hosted class/org/team 集合 404**。
- **浏览器 E2E（本包）** `apps/web/test/e2e-m5b.mjs`：真实 host + 真实 Chromium（桌面 1440×900 / 平板 768×1024 / 手机 390×844，fake microphone / clipboard）。
  - 生命周期四步 + 三端互写（同 round 2，通过）。
  - **未配置态（无 provider）**：8 类托管块渲染；音频「Read-aloud isn't set up here」、口语「Listening and speaking aren't set up here」、对话「Voice turns are off」、插图「No picture drawn」——均含原因、设置链接（`/app/settings?section=keys`）与 Try again，无 Listen/Speak 死按钮，门控期 0 次 `audio/tts`/`speech/transcribe`/`blocks/:id/illustration` 请求；Try again 显示「Still not set up here…」；插图仅 alt 文本、0 张假图；考试显示题目。
  - **DEV-125 UI**：能力设置页 4 行诚实 not-configured + 4 个开关；Plan & billing（升级说明、无购买控件、AI keys 链接）；`/app/class/abc123`（Your class / Classes are hosted / 返回链接）；课程菜单 `Invite coursemates` 创建链接并提示复制；`/shared/<code>` 未登录只读、`/join/<code>` 单用户提示、未知/轮换/关闭 code 立即拒绝。
  - **已配置路径（本地 fake provider + custom 凭据）**：vision 自动 ready、TTS/STT/图像 off；设置页状态文案正确，3 个开关经 UI 写 PUT 并落库；返回课时：`Listen` 播放可解码 MP3（无报错）、口语 fake mic 录音 → `Stop` → STT 转写并评分（`heard: …`）、插图自动绘制 `/api/illustration-files/<id>.png`、对话文本往返「Ciao! What would you like?」且无 voice notice、`/app/notes/<recording>` 重开显示旧转写 → `Transcribe again` 调用 STT 替换 `meta.transcript` + `preview` 且刷新保留、聊天「Connect your school… → Exam timetable photo or PDF」选择器 `accept` 含 `image/png` → 上传 PNG 由视觉模型读取（fake 返回 0 条 → 「Nothing new in that file.」）。
  - Ctrl+K 搜索、手机流程（Today → 课程 → 课时 → 笔记 → 设置，无横向溢出）、0 外部请求、0 未捕获页面错误。
- **证据日志（round 3）**：`docs/qa/m5-b-evidence/round3-{build-env,web-suite-run,companion-suite-run,web-typecheck,m5b-acceptance-vitest-run,e2e-m5b-run,e2e-m4-settings-run,e2e-m5a-run}.txt`；截图 `01`–`19`（新增 `10-settings-capabilities-unconfigured` … `19-photo-import`）。
- **`e2e-m5a.mjs` 以 main 的 DEV-120 终验 final 版为准**（PR #126 `b63832f`，DEV-120 `done`）：68 项检查全过（0 XFAIL）；`/app/classes`、`/app/org`、`/app/teams`、`/app/teachers`、`/app/institutions`、`/app/groups` 与账户菜单机构/班级模式入口按 DEV-122 D4 边界改为正向 check（非 exported 路由不新造，优雅 not-found + 无伪造入口），见 `docs/qa/m5a-acceptance-report.md`。

## 2. 14 条 AC 判定矩阵（round 3 / final）

证据约定：`api` = `apps/web/test/m5b-acceptance.test.ts`；`e2e` = `apps/web/test/e2e-m5b.mjs`；`m4-settings` = `apps/web/test/e2e-m4-settings.mjs`；`m5a` = `apps/web/test/e2e-m5a.mjs`；`m5a-api` = `apps/web/test/m5a-capabilities.test.ts`；`m5-shares` = `apps/web/test/m5-shares.test.ts`；`m4b` = `apps/web/test/m4b-acceptance.test.ts` / `docs/qa/m4b-acceptance-report.md`；`m4-gaps` = `apps/web/test/m4-gaps.test.ts`；证据在 `docs/qa/m5-b-evidence/`。

| AC | 优先级 | 判定 | 证据 | 备注 |
|---|---|---|---|---|
| AC-CRT-13 | P1 | **通过** | `api`（Web 宿主启用 exam+illustration，research 3 类关闭并报 `research: unavailable/not_supported`；文本服务过滤语音块、课时非空；exam 生成 payload+assessment；配置 TTS+STT 后生成 audio/speaking/dialogue/illustration 且 payload 合法）；`e2e`（8 类块全部渲染；未配置态原因 + Try again + 设置链接、无死按钮、零门控请求；考试显示题目；配置态语音/插图/对话正常；截图 05/16） | 残留 UX 观察 O-2 裁定为非 AC 缺口（原因在能力设置页 + 块级 notice 呈现，无空块/死块/伪造） |
| AC-AI-12 | P1 | **通过**（未配置态；真实图像生成 unknown — U-2） | `api`（未配置 `unavailable/disabled` + message + allowance，不调图像端点；配置后生成一次、`files/` 落盘、`/api/illustration-files/<id>.png` 字节一致、块水合、账本 $0.0387、`plan_cap`、失败重试、再次请求不重复计费）；`e2e`（未配置「No picture drawn」+ 原因 + Image settings + Try again、alt 文本、无假图；设置页打开 image 开关后绘图并显示真实 `<img>`；截图 05/15/16）；`m5a-api` | 按 ADR-009：真实图像生成未配置记 unknown，不声称「真实可用」；获取方式见 U-2 |
| AC-AI-14 | P1 | **通过**（未配置态；真实 TTS/STT unknown — U-2） | `api`（TTS 503 结构化 `retryable:false`+`switch`；配置后 voices 200、合成 `{url,seconds,voice,cached}`、clip Bearer+cookie `audio/mpeg` 字节一致、缓存命中、上游 502 `retryable:true` 后重试成功；coach 200；dialogue 200 `{reply,correction,goal_met}` 送场景/历史）；`e2e`（未配置：音频「Read-aloud isn't set up here」、口语「Listening and speaking aren't set up here」、对话「Voice turns are off」均含原因/设置链接/Try again、无死按钮、零门控请求；配置态：Listen 播放可解码 MP3、口语录音→STT 评分、对话文本往返；截图 05/16）；`m5a-api` | O-1 裁定不构成 AC 缺口（官方组件同为会话内状态）；DEV-138 关闭态 P3 文案范围外 |
| AC-AI-15 | P1 | **通过**（未配置态；真实 STT unknown — U-2） | `api`（未配置 503 `capability:'stt'`；配置后 multipart → `{text,language,cached}`、转发 `/audio/transcriptions`、内容缓存、空录音 422；**转写写入录音 `meta.transcript`+`preview` → 重开可读 → 搜索命中 → 新音频重新转写替换 → 旧短语不再命中**）；`e2e`（fake mic 录音 → 配置前后路径：未配置原因/配置后转写评分；`/app/notes/<recording>` 重开旧转写 → `Transcribe again` 调用 STT 替换并刷新保留；截图 17/18）；`m5a-api` | 「结果编辑入口」由 DEV-134 跟踪（范围外）；「可重开/可搜索/可重新转写」本轮已验证 |
| AC-AI-16 | P1 | **通过**（协议 + UI；真实 Operator 视觉调用 unknown — U-1） | `api`（对话附件 `image_url` data URI + 回答落线程；文本模型 400 → `unsupported_capability` `retryable:true`+`switch` 重试成功；文本服务课表照片 422 结构化 vision 拒绝；视觉 custom 服务 200 产出 `channel:'photo'` signals 且 provider 收到 `image_url`+`PHOTO OF A TIMETABLE`；显式关视觉 422 不调 provider）；`e2e`（聊天 composer「Connect your school… → Exam timetable photo or PDF」选择器 `accept` 含 image/png → 上传 PNG 由视觉模型读取并诚实显示结果；截图 19）；`m5a-api`（照片资料建课、关视觉拦截） | 真实 Operator 视觉模型调用本环境无 key，记 unknown（U-1，获取方式见 §5）；Q3 已确认视觉为已配置能力 |
| AC-HOST-07 | P1 | **通过**（同 `AC-AI-14`；真实 TTS/STT unknown — U-2） | 同 `AC-AI-14`（音频/口语/对话交互与未配置态；`e2e` 截图 05/16） | 同 AI-14 备注 |
| AC-HOST-08 | P1 | **通过**（同 `AC-AI-12`；真实图像生成 unknown — U-2） | 同 `AC-AI-12`（生成/存储/水合/账本 + 未配置态；`e2e` 截图 15/16） | 同 AI-12 备注 |
| AC-HOST-09 | P1 | **通过**（同 `AC-AI-15`；真实 STT unknown — U-2） | 同 `AC-AI-15`（转写缓存/保留/重转写/编辑入口范围外；`e2e` 截图 17/18） | 同 AI-15 备注 |
| AC-HOST-10 | P1 | **通过**（同 `AC-AI-16`；真实视觉 unknown — U-1） | 同 `AC-AI-16`（图片理解与导入全链路；音频/视频理解取决于 provider 能力，当前 Operator 服务无音频/视频模型，走明确拒绝；`m5a-api` 覆盖照片资料建课与关闭拒绝） | 真实视觉调用 unknown（U-1） |
| AC-DATA-01 | P0 | **通过** | `api`（13 类对象重启后逐项读回 + SQLite 表计数 + `files/` 文件数）；全 web 套件（`data-management` 等）通过 | 同 round 1/2 |
| AC-DATA-02 | P0 | **通过** | `api`（13 类对象生命周期矩阵：写入→读取→重登→退出重登→重启→`user_version=0→SCHEMA_VERSION`（v2，DEV-124）迁移，每步全通过；迁移快照存在）+ `e2e`（刷新 / 关浏览器重开 / 退出重登 / 重启四步；截图 01） | DEV-124 引入 schema v2 后断言随 `SCHEMA_VERSION` 更新 |
| AC-DATA-05 | P0 | **通过** | `api`（课程生成 `queued/generating`+`draft`→`ready`、失败原因+重试、已完成不丢；对话 SSE `start/delta/done`、失败 `retryable:true` 后重试保存；转写一次性 `{text,language,cached}`+缓存（DEV-122 Q4）；插图 `generating`→`generation_failed` 原因→重试→`ready` 结果保留）；`m4b`（backup/restore job 进度/失败/重试）；`m5a-api`（TTS 上游 502 retryable） | 转写无伪造进度，按契约一次性 + UI busy 态 |
| AC-HOST-01 | P0 | **通过** | `api` + `e2e`（三端视口互写、并发字段合并/同字段后写胜/单行/时长累加/文档 CRDT/偏好/`changes`；0 外网、0 错误；截图 02–04） | 同 round 1/2（R4 口径） |
| AC-HOST-11 | P0 | **部分通过** | 9 项逐条见 §4（`api` HOST-11、`e2e` 搜索/手机/分享、`m5a` final 68 PASS·0 XFAIL、`m4b`、`m4-gaps`） | 6 通过（含 classes，按 DEV-120 终验 / DEV-122 D4 口径，DEV-120 done）· 1 部分（mobile 属最终审计）· 2 unknown（Moodle；零配置 AI 全部能力按 ADR-009）；无本包缺陷 |

## 3. 缺陷清单（最终状态）

> 复现环境统一为：main `bd42581` / Windows 11 / Node v24.22.2；`pnpm --filter @bilimind/web exec vitest run test/m5b-acceptance.test.ts`、`node apps/web/test/e2e-m5b.mjs`、`node apps/web/test/e2e-m4-settings.mjs`、`node apps/web/test/e2e-m5a.mjs`；无外网、无付费调用。本包只报不修，产品代码 0 改动。

**D-M5B-1（P1，@valve DEV-123）— 语音/转写/插图端点缺失 → ✅ 已关闭（round 2）**
- 端点全部路由并返回结构化契约；`exam`+`illustration` 启用，语音块按能力门控；`m5b-acceptance.test.ts` 全部通过。

**D-M5B-2（P1，@valve DEV-123）— 课表图片导入无条件按纯文本模型拒绝 → ✅ 已关闭（round 2 API + round 3 UI）**
- API：视觉服务下 200 产出 `channel:'photo'` signals；文本/关视觉 422 结构化。UI：`e2e` 验证聊天 composer「Connect your school… → Exam timetable photo or PDF」选择器 `accept` 含图片、上传 PNG 由视觉模型读取并诚实显示结果（截图 19）。

**D-M5B-3（P1，@palette DEV-125）— 未配置态无原因/无重试 UI → ✅ 已关闭（round 3）**
- `e2e` 验证：音频/口语/对话/插图均显示「原因 + Try again + 设置链接」，无 Listen/Speak 死按钮、门控期零 gated 请求；Try again 提示仍关闭、能力开启后无需刷新即出现控件/绘图；能力设置页 4 行 `[data-capability]` + 开关真实写 PUT；配置态 TTS 播放、STT 转写评分、插图绘制、对话往返均通过。3 条 XFAIL 已转正，0 XFAIL。

**D-M5B-4（P1，@valve DEV-123）— 转写/图像生成无进度与重试 → ✅ 已关闭（round 2）**
- 转写一次性缓存（DEV-122 Q4）；插图 `generating`→失败原因→重试→`ready` 且结果保留。`m5b-acceptance.test.ts`「AC-DATA-05 (DEV-123 promoted)」通过。

**D-M5B-5（P0 项内缺口，@valve DEV-124 + @palette DEV-125）— classes/分享后端与页面缺失 → ✅ 已关闭（round 3）**
- API：`POST /companion/subjects/:id/share` 200（owner、单成员、`single_user:true`）；匿名 `GET /api/public/shares/:code` 200；`/join/:code` 403 `single_user`；rotate 旧链 404、新链 200；revoke 后 404；hosted class/org/team 集合 404（`m5b-acceptance.test.ts` HOST-11）。UI：`/app/class/<id>`（Classes are hosted + 返回链接）、`/shared/<code>` 未登录只读、`/join/<code>` 单用户提示、失效/轮换/关闭 code 拒绝、课程菜单 Invite 创建并提示复制、Plan & billing 单用户与升级说明（`e2e` 截图 11–14；`e2e-m4-settings` 通过）。`m5-shares.test.ts` 全量通过。
- hosted-only 路由（`/app/classes`、`/app/org`、`/app/teams`、`/app/teachers`、`/app/institutions`、`/app/groups`）与账户菜单机构/班级模式入口：由 **DEV-120 终验（PR #126 `b63832f`，DEV-120 已 `done`）** 按 DEV-122 D4 边界裁定为不新造页面、优雅 not-found + 无伪造入口，并在 final `e2e-m5a.mjs` 中以正向 check 覆盖（68 PASS · 0 FAIL · 0 XFAIL）。

**观察项（最终裁定）**
- **O-1 → 非 AC 缺口**（`AC-AI-14`「官方支持范围内」：官方导出组件同样为会话内状态）。产品增强候选：跨刷新保存口语尝试/对话记录——交 @wire 决定是否立项，不阻塞。
- **O-2 → 非 AC 缺口**（能力状态在 Settings → AI capabilities + 块级 notice 呈现；无空块/死块/伪造）。非阻塞 UX 观察，可选并入 DEV-138 文案小单（@palette / @wire）。

**范围外 / 待后续（不属本包判定）**
- **DEV-134**：转写结果编辑入口（AC-AI-15 编辑面）；**DEV-138**：Speaking/Dialogue 关闭态 P3 文案；**AC-DEL-01..13**：最终交付审计（含 AC-DEL-07 手机完整端到端流程，U-3）。

## 4. AC-HOST-11 — README "Not here" 9 项逐条核对表（final）

README.md L51–55 原文：*"These are on bilimind.com, the hosted version: sync across devices, mobile, classes, Moodle, timetable links, narration and speaking practice, search across everything, backups, and AI with no setup."*

| # | 项（README 原文） | 判定 | 证据 |
|---|---|---|---|
| 1 | sync across devices（AC-HOST-01） | **通过** | `m5b-acceptance.test.ts`「AC-HOST-01」+ `e2e-m5b.mjs` 三端视口/互写（76 PASS） |
| 2 | mobile（AC-DEL-07 完整流程） | **部分** | `e2e-m5b.mjs` 手机 390×844：Today → 课程 → 课时 → 笔记 → 设置均可打开，Today/设置无横向溢出（截图 07–09）；完整端到端 AC-DEL-07 属最终交付审计（U-3，范围外） |
| 3 | classes（AC-SU-09/AC-SRC-08） | **通过**（单用户表面，按 DEV-120 终验 / DEV-122 D4 口径） | `/app/class/<id>` 诚实单用户页（Classes are hosted）、`/shared/<code>` 只读公开页、`/join/<code>` 单用户提示、Team/Plan 单用户态、分享链全生命周期（`e2e` 截图 12–14 + `api` HOST-11）；非 exported 的 hosted 班级/机构/教师路由按 D4 不新造、优雅 not-found，`e2e-m5a.mjs` final 68 PASS · 0 FAIL · 0 XFAIL 覆盖；DEV-120 终验 `AC-SU-09` 通过且 DEV-120 已 `done`（`docs/qa/m5a-acceptance-report.md`）；真实 Moodle/Classroom 班级数据见 #4 |
| 4 | Moodle（AC-SRC-08/AC-HOST-05） | **unknown** | 代码对照（verified by read）：Integrations 含 Moodle 条目，`integrations/api.ts:87-90` 同步返回 `not_configured`「Moodle sign-in is not set up on this instance…」；无真实 Moodle 账号/后端连接（U-4，获取方式：Operator 提供 Moodle key/SSO 并接入后端） |
| 5 | timetable links（日历链接导入课表，AC-SRC-08/AC-PLN） | **通过** | `m5b-acceptance.test.ts` HOST-11：`POST /api/companion/ingest/ics` 生成课程/槽位/截止与 `kind:'ics'` 连接；`m4-gaps.test.ts` 覆盖多事件/幂等/更新/网络源（全套件通过） |
| 6 | narration and speaking practice（AC-AI-14） | **通过**（未配置态；真实 TTS/STT unknown — U-2） | 服务端契约 + 未配置态（原因/Try again/设置链接/零假音频）+ fake provider 配置态（TTS 播放、STT 转写评分、对话往返）+ `m5a-api`（§2 `AC-AI-14/15`）；按 ADR-009 真实能力记 unknown，不声称真实可用 |
| 7 | search across everything（AC-SRC-01..03） | **通过** | `e2e-m5b.mjs`：`Ctrl+K` → `Search` 对话框输入 `memory` 返回 10 条命中（截图 06）；`m5b-acceptance.test.ts`：`/api/search` 四组 `courses/lessons/content/materials`；AC-AI-15 的转写 `preview` 搜索命中并随重新转写更新 |
| 8 | backups（AC-EXP-04..06） | **通过** | `m4b` 全链路（备份 zip/恢复/删除/迁移）通过并在全 web 套件运行；`m5b-acceptance.test.ts` HOST-11 确认 `POST /api/data/backup` → 202 job；`docs/qa/m4b-acceptance-report.md` |
| 9 | AI with no setup（自托管等价：自配模型服务完成全部 AI 功能，AC-AI-19/AC-SET-03） | **unknown**（ADR-009 能力边界） | 自配 provider 下文本对话、建课/课时生成、判分、视觉图片理解与课表照片读取、TTS/STT/图像生成端点与能力开关均可用（fake provider 协议 + UI 全链路 verified；`m5a-api`/`m5b-acceptance.test.ts`/`e2e`）；Operator 实际服务只有读图 + 语言模型，TTS/STT/图像生成未配置 → 按 ADR-009 记为 unknown（U-2），不声称「全部 AI 功能真实可用」 |

## 5. unknown 与未执行项（获取方式）

- **U-1 真实视觉 provider 调用（AC-AI-16 / AC-HOST-10）**：fake 视觉 provider 已验证完整协议与 UI（对话 `image_url`、课表照片导入、照片资料建课、文本/关视觉拒绝）；**未调用 Operator 真实多模态服务**（本环境无 Operator key，零花费）。获取方式：Operator 在 Settings → AI keys 配置其读图模型（custom 服务自动 vision ready；preset 可显式开启），用课表照片与聊天附件各复跑一次；若真实模型拒绝图片，走 `unsupported_capability` 分支即可判真实服务面（ADR-009 revisit trigger）。
- **U-2 真实 TTS / STT / 图像生成（AC-AI-12/14/15、AC-HOST-07/08/09）**：Q3 + ADR-009 确认 Operator 当前服务不具备；本轮「未配置 + 原因 + 可重试」全部通过、已配置路径以 fake provider 验证。获取方式：Operator 配置具备 TTS（`/audio/speech`）、STT（`/audio/transcriptions`）、图像生成（`/images/generations`）的 OpenAI 兼容服务 → Settings → API keys 开启开关 → 按本报告 §1 命令复验真实输出并更新 unknown；在此之前 **不声称真实可用**。
- **U-3 AC-DEL-07 手机完整端到端流程**：属最终交付审计（AC-DEL-01..13 另单），本轮提供手机基础流程证据（§4 #2）。
- **U-4 Moodle / Classroom 等真实第三方连接（AC-HOST-11 #4）**：需 Operator 本人账号/授权与后端接入；获取方式同 M4-A U-1/U-3。
- **U-5 并发「同字段后写胜」的 R4 裁定**：`AC-HOST-01` 按 DEV-76 R4 口径判通过；该口径在验收标准中标注「Operator 待确认」，未在本包重新裁定。

## 6. 证据索引（round 3）

- **报告与测试**：`docs/qa/m5b-acceptance-report.md`；`apps/web/test/m5b-acceptance.test.ts`（22 条，0 `it.fails`）；`apps/web/test/e2e-m5b.mjs`（76 PASS · 0 FAIL）；`apps/web/test/e2e-m5a.mjs`（main 的 DEV-120 终验 final 版：68 PASS · 0 FAIL · 0 XFAIL）；`apps/web/test/e2e-m4-settings.mjs`（80 PASS · 0 FAIL）
- **日志**（`docs/qa/m5-b-evidence/`）：
  - `round3-build-env.txt`：基线 SHA `bd42581…`、Node/pnpm、构建产物字节数
  - `round3-m5b-acceptance-vitest-run.txt`：22 passed（0 expected fail）
  - `round3-e2e-m5b-run.txt`：76 PASS · 0 FAIL
  - `round3-e2e-m4-settings-run.txt`：80 PASS · 0 FAIL
  - `round3-e2e-m5a-run.txt`：68 PASS · 0 FAIL · 0 XFAIL（main 的 DEV-120 终验 final `e2e-m5a.mjs`，在合并后 `8abf737` 上复跑）
  - `round3-web-suite-run.txt`：21 files · 319 passed（0 expected fail）
  - `round3-companion-suite-run.txt`：20 files · 317 passed
  - `round3-web-typecheck.txt`：通过
  - 保留 round 1/2 日志（`build-env.txt`、`round2-*` 等）
- **截图**（`docs/qa/m5-b-evidence/`，round 3 刷新）：`01`–`09`（生命周期、三端、未配置态课时、搜索、手机）+ 新增 `10-settings-capabilities-unconfigured.png`、`11-settings-plan.png`、`12-class-page.png`、`13-shared-page-anon.png`、`14-join-page-anon.png`、`15-settings-capabilities-on.png`、`16-lesson-configured.png`、`17-transcript-reopened.png`、`18-transcript-again.png`、`19-photo-import.png`
- **测试债清理位置**：`apps/web/test/e2e-m4-settings.mjs`（Plan & billing 只查控件/价格 + hosted 升级说明文案）；`apps/web/test/e2e-m5a.mjs` 以 main 的 DEV-120 终验 final 版为准（PR #126 `b63832f`：4 条首轮 XFAIL 转正 + 2 条 D4 边界正向 check + `:311` 账本总额 `until` 等待；本分支对该文件的旧改动已丢弃）。

## 7. 收口与后续

1. **本包 M5 门槛：达成（按 ADR-009）** — 14 条：通过 13 · 部分通过 1（`AC-HOST-11`，余项均为范围外/基线 D4/外部未知）；0 失败；D-M5B-1..5 全部关闭；本包无未关闭缺陷。可转 `in_review` 交 Operator 确认。
2. **后续（不属本包判定）**：
   - DEV-134（转写结果编辑入口）、DEV-138（Speaking/Dialogue 关闭态 P3 文案）按各自单据跟踪。
   - DEV-120 终验（PR #126 `b63832f`）已 `done`：`e2e-m5a.mjs` final 68 PASS · 0 FAIL · 0 XFAIL，非 exported 的 hosted 路由按 DEV-122 D4 边界以正向 check 覆盖。
   - AC-DEL-01..13 最终交付审计另单（含 AC-DEL-07 手机完整流程）。
3. **真实服务复验触发（ADR-009 revisit）**：Operator 配置视觉 / TTS / STT / 图像生成服务后，按 §5 U-1/U-2 获取方式复验并把对应 unknown 更新为实测结果。
