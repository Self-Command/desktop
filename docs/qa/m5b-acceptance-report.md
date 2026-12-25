# M5 验收报告 B — 语音/图像/8 类块与数据生命周期（DEV-121）

- **日期**：2026-12-25（**round 2**，DEV-123 合入后复验；round 1 见 §0）
- **验收人**：@filter（独立验收，未参与实现）
- **验收范围**：`docs/product/bilimind-self-hosted-web-acceptance-criteria.md` 中 M5 标签属于本包的 14 条 AC：`AC-CRT-13`；`AC-AI-12/14/15/16`；`AC-HOST-07/08/09/10`；`AC-DATA-01/02/05`；`AC-HOST-01/11`。
- **验收对象（round 2）**：**main `a7f6c570f73a8871fb3a01983dfac618990c3e23`**（`git log -1`：`feat(web): voice, speech, illustration, vision and M5 block capabilities (DEV-123) (#103)`；含 PR #102 本包 round 1、#104 M5-A、#106 M4-B 终验、#61/#101），加本 PR 仅测试/报告/证据文件（`apps/web/test/m5b-acceptance.test.ts`、`apps/web/test/e2e-m5b.mjs`、`docs/qa/m5b-acceptance-report.md`、`docs/qa/m5-b-evidence/round2-*` 与刷新截图；产品代码 0 改动）。
- **状态声明**：本报告与测试在分支 `agent/filter/dev-121-m5b-round2` 提交；全部结论基于本机运行（真实 web host `dist/main.cjs` + 真实 Chromium + 本地 fake provider / 种子数据，无 AI 付费调用、无外网）；**无 CI 证据**（未查询也未等待 GitHub Actions）。DEV-124（PR #105）与 DEV-125（PR #107）在 round 2 期间仍未合入 main（`gh pr view`：均 `OPEN`），按任务口径保留等 wakeup 后 final 复验；本包**保持 `in_progress`**。
- **Q3 口径（Operator 已确认 2026-12-25）**：自配模型服务**只有读图（视觉）+ 语言大模型**；**TTS / STT / 图像生成均不具备**。视觉按「已配置 → 真实可用」验证（本环境无 Operator key，协议层用 fake provider，真实调用记 unknown）；TTS/STT/图像生成按「未配置 + 原因 + 可重试」验收，真实能力记 unknown；不以占位图/假音频/假转写冒充。

| 项 | 值 |
|---|---|
| 验证基线（round 2） | main `a7f6c570f73a8871fb3a01983dfac618990c3e23`（与 `origin/main` 一致；验收期间未前进） |
| 验证分支 | `agent/filter/dev-121-m5b-round2`（仅测试、证据与报告） |
| 构建对象 | `apps/web/dist/main.cjs`（5,306,797 B / 5182 KB）+ `dist/folder-worker.cjs`（5,598,482 B）+ `pnpm --filter @bilimind/web spa` 生成的 SPA（`apiBase=/api`） |
| API 验收套件 | `apps/web/test/m5b-acceptance.test.ts`：**22 passed · 0 expected fail**（round 1 的 9 条 `it.fails` 全部转正改写，文件内已无 `it.fails` 守卫） |
| 浏览器 E2E | `apps/web/test/e2e-m5b.mjs`：**42 PASS · 3 XFAIL · 0 FAIL**（3 条 XFAIL 为「未配置态内联重试/设置动作」守卫，等 DEV-125） |
| 全 web 套件 | `pnpm --filter @bilimind/web test`：**19 files · 280 passed + 3 expected fail**（含新 `m5a-capabilities.test.ts` 与 m5b 22 条；3 个 expected fail 不属于本包）；`pnpm --filter @bilimind/companion test`：**20 files · 315 passed**；`pnpm --filter @bilimind/web typecheck` 通过 |
| 环境 | Windows 11 Pro for Workstations 10.0.26200 · Node v24.22.2 · pnpm 10.18.1 · Chrome（playwright-core，headless，`channel: chrome`，fake microphone 用于录音→转写路径）· 本地 fake provider（`/chat/completions`、`/audio/speech`、`/audio/transcriptions`、`/images/generations`） |
| 外网核对 | 浏览器仅访问实例源（`e2e-m5b.mjs` 断言 0 次外部请求）；API 套件只访问 `127.0.0.1` 的 fake provider；无 `bilimind.com` 出站 |

## 0. 轮次记录

| 轮次 | 基线 main | 变化 | 结果 |
|---|---|---|---|
| round 1 | `fd57b85` | 首轮验收（M5 Wave 1 并行，未等实现） | 通过 3 · 部分通过 3 · 失败 8；报告 PR #102 已合入 `13cf06e` |
| **round 2** | **`a7f6c57`** | **DEV-123 合入**（能力开关、`/api/audio/*`、`/api/speech/*`、`/api/blocks/:id/illustration`、视觉读图、`exam`+`illustration` 启用与语音门控）；DEV-125/DEV-124 仍未合入 | **通过 5 · 部分通过 8 · 失败 1**；9 条 `it.fails` 已转正；3 条 XFAIL 保留等 DEV-125 |

## 结论

**本包 M5 门槛：未达成（main `a7f6c57`；较 round 1 大幅收敛，余项均等 DEV-124 / DEV-125 或真实服务）** — 14 条 AC：**通过 5 · 部分通过 8 · 失败 1**。

| 判定 | 数量 | AC |
|---|---|---|
| 通过 | 5 | `AC-CRT-13`（本轮转正）、`AC-DATA-01`、`AC-DATA-02`、`AC-DATA-05`（本轮转正）、`AC-HOST-01` |
| 部分通过 | 8 | `AC-AI-12`、`AC-AI-14`、`AC-AI-15`、`AC-AI-16`、`AC-HOST-07`、`AC-HOST-08`、`AC-HOST-09`、`AC-HOST-10` |
| 失败 | 1 | `AC-HOST-11`（9 项：4 通过 · 3 部分 · 1 失败 · 1 unknown） |
| unknown | — | 真实视觉/TTS/STT/图像服务调用（§5 U-1/U-2），已计入上述「部分通过」的备注 |

**本轮关闭（D-M5B 缺陷）**
- **D-M5B-1 已关闭（DEV-123）**：语音/转写/插图端点全部路由并返回结构化契约（503 `capability_not_configured` + `capability/reason/message/switch`，`retryable:false`；不触达上游）；`exam` + `illustration` 在 Web 宿主运行时启用；`audio/speaking/dialogue` 按 TTS（speaking 另需 STT）门控写入——未配置时不生成死块。9 条 `it.fails` 已逐条转正并通过。
- **D-M5B-2 已关闭（DEV-123，API 面）**：`POST /api/companion/ingest/file` 在先配置视觉的 custom 服务下接受课表照片（`image_url` 送模型、产出 `channel:'photo'` signals）；文本模型/显式关闭视觉时返回结构化 422 `capability_not_configured`（`capability:'vision'`、`reason:'photo_reading_off'`、`switch`），不再无条件按文本模型拒绝。
- **D-M5B-4 已关闭（DEV-123）**：转写为一次性 `{text,language,cached}`（DEV-122 Q4 裁定无进度，不伪造进度）并缓存；插图暴露 `generating`（`retry_after`）进度、失败 `unavailable/generation_failed` 原因、再次 POST 即重试成功、完成后结果保留且水合到块。

**仍部分通过（余项）**
- **DEV-125 UI（PR #107，未合入）**：能力设置页/开关（`GET/PUT /api/capabilities` 的 UI 入口）与各块未配置态的内联「去设置/重试」动作尚未在 main 上；e2e 3 条 XFAIL 即此三项（音频、对话、插图块——原因文本已由服务端给出并通过，缺的是块内动作）。图片资料/课表照片的前端选择器仍为 `accept="application/pdf"`（PR #107 已改）。
- **真实服务（Q3，§5）**：Operator 无 TTS/STT/图像生成，本轮以 fake provider 验证协议与状态机；真实视觉调用需 Operator key；真实 TTS/STT/图像需将来配置后复验——均记 unknown，不计通过。
- **DEV-124（PR #105，未合入）**：`AC-HOST-11` #3 classes（`POST /api/companion/subjects/:id/share` 仍 404；`/app/class/*` 在 PR #107）与 Moodle 真实连接（unknown）。

**受影响的 8 条 P1（`AC-AI-12/14/15/16`、`AC-HOST-07/08/09/10`）本轮由「失败」升为「部分通过」的原因**：服务端契约、状态机、视觉读图、能力门控与未配置态原因均已验证（fake provider / E2E），但端到端「通过」还差 DEV-125 的配置与重试 UI 动作，以及 Q3 下的真实服务验证。

## 1. 验证环境与命令（round 2，可复现）

```sh
pnpm install --frozen-lockfile
node apps/companion/scripts/merge.mjs          # 刷新 merged/（git checkout 后 ensure-merged 只检查存在性，需显式重建）
pnpm --filter @bilimind/web spa                # Nuxt 静态构建 -> apps/companion/spa（apiBase=/api）
pnpm --filter @bilimind/web build              # dist/main.cjs 5306797 B + folder-worker.cjs 5598482 B
pnpm --filter @bilimind/web typecheck          # 通过
pnpm --filter @bilimind/web test               # 19 files, 280 passed + 3 expected fail
pnpm --filter @bilimind/companion test         # 20 files, 315 passed
pnpm --filter @bilimind/web exec vitest run test/m5b-acceptance.test.ts --reporter=verbose   # 22 passed (0 expected fail)
node apps/web/test/e2e-m5b.mjs                 # 42 PASS · 3 XFAIL · 0 FAIL
```

- **API 验收套件** `apps/web/test/m5b-acceptance.test.ts`：22 条全部为 `it`（无 `it.fails`）。覆盖：Web 宿主运行时目录与能力门控（exam/illustration 启用、research 3 类关闭）、文本服务过滤语音块、生成 `exam`（payload+assessment）、配置能力后生成 `audio/speaking/dialogue/illustration`、端点契约探针（valve 的 M5-A 对齐版保留）、TTS/STT/dialogue/coach/illustration 的未配置 503 与配置后成功路径、视觉（对话附件 + 课表照片导入 + 关闭视觉拒绝）、AC-DATA-01/02 全对象矩阵、AC-DATA-05（课程 draft/失败/重试、对话 SSE、转写一次性缓存 + 插图失败/重试）、AC-HOST-01 并发/跨端、AC-HOST-11 探针。
- **浏览器 E2E** `apps/web/test/e2e-m5b.mjs`：真实 host + 真实 Chromium（桌面 1440×900 / 平板 768×1024 / 手机 390×844、fake microphone）：生命周期四步、三端一致与互写、真实课时页 8 类托管块渲染与交互（音频 Listen、口语 fake mic 录音→Stop→转写 503 原因、对话发送、插图 alt/原因、考试作答入口）、Ctrl+K 搜索、手机流程、0 外网请求、0 未捕获页面错误。3 条 XFAIL 为未配置态内联「重试/去设置」动作（等 DEV-125）。
- **证据日志（round 2）**：`docs/qa/m5-b-evidence/round2-{build-env,web-suite-run,companion-suite-run,web-typecheck,m5b-acceptance-vitest-run,e2e-m5b-run}.txt`；截图 `01`–`09` 已由本轮运行刷新（`05-hosted-blocks-lesson.png` 现含块内未配置原因）。
- **守卫改写与契约差异（已在测试注释中注明）**：
  1. 未配置能力为 `503 { code:'capability_not_configured', capability, reason, message, retryable:false, switch:{route:'/app/settings?section=keys'} }`——round 1 守卫误期望 `retryable:true`，按 DEV-123 契约 v1 §1 改为 `false` + `switch`（「可重试」由 settings 开关提供，不盲目重试）。
  2. `GET /api/audio/voices` 返回未包 envelope 的 `{ voices:[…] }`；`POST /api/audio/tts`、`/api/speech/transcribe` 包 `{ data: … }`；`POST /api/blocks/:id/illustration` **不包** `data`（与 `useIllustration.ts` 一致）。
  3. `coach` / `dialogue` 走 active 文本模型、不需要 TTS；非 dialogue 块 → 404 `{message:'Block not found.'}`。
  4. 转写为一次性结果（无进度字段，DEV-122 Q4 裁定）；插图有 `generating`（`retry_after`）→`ready` / `unavailable` 状态机。
  5. 视觉：对话附件仅在显式 `vision.enabled:false` 时前置拦截（preset 的模型拒绝路径保留，M2 不回归）；课表照片/照片资料要求 vision ready。
  6. 插图块在图像生成关闭时仍可生成与渲染（alt 文本教学）；仅当图像生成开启时触发状态机。
  7. `merge.mjs` 需在切换 main 后显式运行（`ensure-merged.mjs` 只检查 `merged/` 是否存在，旧 checkout 会读到过期生成树）——本轮环境备注，非产品缺陷。

## 2. 14 条 AC 判定矩阵（round 2）

证据约定：`api` = `apps/web/test/m5b-acceptance.test.ts`；`e2e` = `apps/web/test/e2e-m5b.mjs`；`m5a` = `apps/web/test/m5a-capabilities.test.ts`（DEV-123 自带）；`m4b` = `apps/web/test/m4b-acceptance.test.ts` / `docs/qa/m4b-acceptance-report.md`；`m4-gaps` = `apps/web/test/m4-gaps.test.ts`；证据位于 `docs/qa/m5-b-evidence/`。判定：通过 / 部分通过 / 失败。

| AC | 优先级 | 判定 | 证据 | 备注 |
|---|---|---|---|---|
| AC-CRT-13 | P1 | **通过**（本轮转正） | `api`（目录：Web 宿主运行时启用 `exam`+`illustration`，research 3 类关闭；文本服务下 3 类语音块被过滤且课时完整非空；research 类型回复被 schema 拒绝；**exam 生成**：payload + 题目+assessment 关联；**配置 TTS+STT 后** writer 写出 audio/speaking/dialogue/illustration 且 payload 合法，关闭时同一回复不写语音块）；`e2e`（真实课时页 8 类块全部渲染、非空、非 Unknown、无假图/假音频；考试开始显示题目；截图 05）；`m5a`（DEV-123 自带能力契约套件，含 research 关闭理由） | 8 类渲染组件齐全；`exam`/`illustration` 与能力就绪的语音块可生成；未配置时不生成死块；research 3 类按契约关闭并报 `research: unavailable/not_supported`。残留：课时内未单独提示「因 TTS 未配置而未写语音块」；能力开关 UI 等 DEV-125（O-2） |
| AC-AI-12 | P1 | **部分通过**（↑ 失败） | `api`（图像生成关闭：`POST /api/blocks/:id/illustration` → 200 `unavailable/disabled` + message + `allowance{course_used:0,course_limit:null,month_used:0,week_spend_usd:0,using_own_key:true}`，不调 `/images/generations`；非 illustration 块 404；**开启后**：`generating`→`ready`（1024×1024、`/api/illustration-files/<id>.png`）、文件字节一致、账本计 $0.0387、块水合 `payload.image`、再次请求不重复计费）；`e2e`（未配置：alt 文本教学 + 块内原因「…image generation cannot run…Settings」PASS；内联重试/设置动作 XFAIL）；`m5a`（`plan_cap`、失败重试、`no_subject`） | 服务端与状态机达标；真实图像服务 unknown（U-2）；`Put 能力开关 UI` 与内联动作等 DEV-125（D-M5B-3 遗留） |
| AC-AI-14 | P1 | **部分通过**（↑ 失败） | `api`（TTS 未配置 503 结构化含 `reason:'disabled'` + `switch`、上游 0 调用；开启后 voices 200、合成 `{url:/api/audio/clips/<sha256>.mp3, seconds>0, voice:'alloy', cached:false}`、`/audio/speech` 只调 1 次、clip Bearer+会话 cookie 均可取回 `audio/mpeg` 字节一致、同文本命中缓存、上传 500 → 502 `upstream_error` `retryable:true` 后重试成功；coach 200 `{tip}`；dialogue 200 `{reply, correction, goal_met}` 且把场景/历史送给文本模型）；`e2e`（音频 Listen 显示「…(tts) cannot run…Settings」；口语 fake mic 录音→停止→显示「…(stt) cannot run…Settings」；对话发送显示「needs your AI key…Settings and try again」；均非裸 404/伪造）；`m5a`（coach/dialogue/voices） | 服务端与未配置原因达标；真实 TTS/STT unknown（U-2）；设置 UI 与内联动作等 DEV-125；观察 O-1：口语/角色扮演尝试仅存于页面内存，未见服务端持久化 |
| AC-AI-15 | P1 | **部分通过**（↑ 失败） | `api`（transcribe 未配置 503 结构化 `capability:'stt'`；开启后 multipart → 200 `{text, language, cached:false}`、转发 `/audio/transcriptions` 字段 `model:'whisper-1'/language/response_format`、同音频二次 `cached:true` 不再计费、空录音 422、不伪造转写）；`e2e`（fake mic 录音 → 上传 `/speech/transcribe` → 块内显示 STT 未配置原因）；`m5a`（transcribe/coach/dialogue） | 服务端与录音→原因链路达标；真实 STT unknown（U-2）；能力开关 UI 等 DEV-125；转写结果的编辑/搜索/重开沿用现有 items PATCH（dev-123 契约 Q5，本轮未新增 UI 验证） |
| AC-AI-16 | P1 | **部分通过**（≈ 部分，导入 API 达标） | `api`（对话附件 → provider 收到 `image_url` data URI、回答落线程；文本模型 400 → `unsupported_capability` `retryable:true` + `switch` + 重试成功；文本服务课表照片 → 422 `capability_not_configured capability:'vision' reason:'photo_reading_off'` 结构化；**配置视觉的 custom 服务** → 200，`channel:'photo'`，facts 落 `deadline.create`（含 `due_at`），provider 收到 `image_url` + `PHOTO OF A TIMETABLE`；显式关视觉 → 422 且不调 provider）；`m5a`（照片资料建课、关闭视觉拦截）；`e2e`（对话附件入口既有） | 服务端与协议达标（fake vision）；真实 Operator 视觉调用 unknown（U-1）；前端图片选择器仍 `accept="application/pdf"`（PR #107 已改，等 DEV-125）；`m5a` 的图片资料建课为 DEV-123 自带证据 |
| AC-HOST-07 | P1 | **部分通过**（↑ 失败） | 同 `AC-AI-14`（audio/speaking/dialogue 服务端、未配置原因、E2E） | 语音/口语保存结果的服务端持久化未实现（O-1）；真实服务 unknown |
| AC-HOST-08 | P1 | **部分通过**（↑ 失败） | 同 `AC-AI-12`（插图生成/存储/水合/账本/状态机） | 等 DEV-125 UI 动作与真实图像服务 |
| AC-HOST-09 | P1 | **部分通过**（↑ 失败） | 同 `AC-AI-15`（转写/STT） | 等 DEV-125 与真实 STT |
| AC-HOST-10 | P1 | **部分通过**（≈ 部分） | 同 `AC-AI-16`（图片对话理解 + 课表照片导入 API）；音频/视频资料理解取决于 provider 能力（当前 Operator 服务无音频/视频模型，走明确拒绝） | 等 DEV-125 与真实视觉调用 |
| AC-DATA-01 | P0 | **通过** | `api`（13 类对象重启后逐项读回 + SQLite 表计数 + `files/` 文件数） | 与 round 1 同一套件、同一结论 |
| AC-DATA-02 | P0 | **通过** | `api`（13 类对象生命周期矩阵：写入→读取→重登→退出重登→重启→`user_version=0→1` 迁移，每步全通过；迁移快照存在）+ `e2e`（浏览器刷新/关浏览器重开/退出重登/重启四步，截图 01） | 与 round 1 同一套件、同一结论 |
| AC-DATA-05 | P0 | **通过**（本轮转正） | `api`（课程生成：`queued/generating` + `draft` 实时进度 → `ready`；失败 `status:'failed'` + `failure_reason`，重试成功，已完成不丢；对话 SSE `start/delta/done`、provider 500 → `error retryable:true` 后重试成功并保存；**转写**一次性 `{text,language,cached}` + 缓存（按 DEV-122 Q4 无进度、不伪造）；**插图** `generating`→失败 `unavailable/generation_failed` 带原因→再次 POST 重试→`ready`，结果保留不再调上游）；`m4b`（backup/restore/delete job progress/error/retry）；`m5a`（TTS 上传失败 502 retryable） | 现有耗时操作均有真实进度/处理中、失败原因与重试，已完成结果不丢；转写为契约裁定的一次性结果 + UI busy 态 |
| AC-HOST-01 | P0 | **通过** | `api` + `e2e`（三端视口、互写、并发字段合并/同字段后写胜/单行/时长累加/文档 CRDT/偏好/`changes`；0 外网、0 错误；截图 02–04） | 与 round 1 同一套件、同一结论 |
| AC-HOST-11 | P0 | **失败** | 9 项逐条见 §4（`api` HOST-11 探针、`e2e` 搜索与手机流、`m4b`、`m4-gaps`、`docs/qa/m5b-acceptance-report.md` §4） | 4 通过 · 3 部分 · 1 失败（classes）· 1 unknown（Moodle）；等 DEV-124/DEV-125 与真实账号/服务 |

## 3. 缺陷清单（状态更新）

> 复现环境统一为：main `a7f6c57` / Windows 11 / Node v24.22.2；`node apps/web/test/e2e-m5b.mjs` 或 `pnpm --filter @bilimind/web exec vitest run test/m5b-acceptance.test.ts`；无外网、无付费调用。本包只报不修，产品代码 0 改动。

**D-M5B-1（P1，@valve DEV-123）— 语音/转写/插图运行时端点缺失 → ✅ 已关闭（round 2 复验）**
- 复验：端点全部路由（`GET /api/audio/voices`、`POST /api/audio/tts`、`POST /api/speech/{transcribe,coach,dialogue}`、`POST /api/blocks/:id/illustration`）；未配置返回 503 `capability_not_configured`（`capability/reason/message/switch`、`retryable:false`）；配置后返回真实契约（fake provider）；`exam`/`illustration` 启用，语音块按能力门控。证据：`m5b-acceptance.test.ts` 全部 22 条（含原 9 条 `it.fails` 转正）+ `round2-m5b-acceptance-vitest-run.txt`。

**D-M5B-2（P1，@valve DEV-123）— 课表图片导入无条件按纯文本模型拒绝 → ✅ 已关闭（API 面；round 2 复验）**
- 复验：`POST /api/companion/ingest/file` 在配置视觉的 custom 服务下 200 并产出 `channel:'photo'` signals（`image_url` 送模型）；文本服务/显式关视觉为 422 结构化 `capability_not_configured`（`capability:'vision'`、`switch`），文案指向 Settings 而非旧「只调用文本模型」。
- 遗留（UI，归 DEV-125）：`exported/app/components/companion/create/PhotoImport.vue:71` 仍 `accept="application/pdf"`，PR #107 已改为接受图片；待其合入后复验前端入口（O-3）。

**D-M5B-3（P1，@palette DEV-125）— 未配置态原因已显示，内联「重试/去设置」动作仍缺 → 🔶 部分改善，遗留 DEV-125**
- 本轮改善（verified）：E2E 中音频块点 Listen 显示「…synthesis (tts) cannot run. Add an OpenAI-compatible service in Settings first.」；口语块 fake mic 录音→停止显示「…speech transcription (stt) cannot run…Settings…」；对话块显示「This needs your AI key… Add a … key in Settings and try again.」；插图块显示「…image generation cannot run…Settings…」——均不再是裸 `Not found.` 或静默 alt 文本，也未伪造结果。
- 仍缺：块内没有可点击的重试/去设置动作（3 条 XFAIL 守卫：`e2e-m5b.mjs` audio/dialogue/illustration 的 inline action 检查）；能力开关设置页（`GET/PUT /api/capabilities` 的 UI）未在 main（PR #107 `overlay/app/components/companion/settings/Capabilities.vue` 等未合入）。等 DEV-125 合入后转正 3 条 XFAIL。

**D-M5B-4（P1，@valve DEV-123）— 转写与图片生成无进度/重试 → ✅ 已关闭（round 2 复验）**
- 复验：转写按 DEV-122 Q4 契约一次性返回 `{text,language,cached}`（缓存命中不重复计费，空录音 422，不伪造）；插图 `generating`（`retry_after`）→ 失败 `unavailable/generation_failed` 带原因 → 再次 POST 重试 → `ready` 且结果保留。证据：`m5b-acceptance.test.ts`「AC-DATA-05 (DEV-123 promoted)」。

**D-M5B-5（P0 项内缺口，@valve DEV-124 + @palette DEV-125）— classes/分享后端与页面缺失 → 🔶 遗留（PR #105/#107 未合入）**
- 复验（main `a7f6c57`）：`POST /api/companion/subjects/:id/share` → 404 `{"message":"Not found."}`（`m5b-acceptance.test.ts` HOST-11 探针）；构建产物仍无 `/app/class/*`、`/shared/*` 路由（PR #107 新增 `overlay/app/pages/app/class/[id].vue`、`shared/[code].vue`、`join/[code].vue` 等）；DEV-124 PR #105 当前 `CONFLICTING`。等两者合入后复验并关闭。

**观察项（不计缺陷，供 @trigger 裁定是否立项）**
- **O-1 口语/角色扮演结果未服务端持久化**：`SpeakingBlock.vue` 的 `attempts` 与 `DialogueBlock.vue` 的 `turns` 为组件内响应式状态，刷新即失；AC-AI-14「口语/角色扮演可录音或交互并保存结果」的「保存」目前仅限会话内。归属待定（可能随 DEV-125 块状态或后续切片）。
- **O-2 课时内未说明被省略的语音块**：文本服务下 writer 不写 `audio/speaking/dialogue`（正确、无死块），但课时里没有「因 TTS/STT 未配置而未生成语音块」的提示；原因目前只在 `/api/capabilities` 与已有块的未配置状态中可见。DEV-125 设置页能力状态可部分补齐。
- **O-3 前端图片选择器**：见 D-M5B-2 遗留（PR #107 已覆盖）。

## 4. AC-HOST-11 — README "Not here" 9 项逐条核对表（round 2）

README.md L51–55 原文：*"These are on bilimind.com, the hosted version: sync across devices, mobile, classes, Moodle, timetable links, narration and speaking practice, search across everything, backups, and AI with no setup."*

| # | 项（README 原文） | 判定 | 证据 |
|---|---|---|---|
| 1 | sync across devices（AC-HOST-01） | **通过** | `m5b-acceptance.test.ts`「AC-HOST-01」+ `e2e-m5b.mjs` 三端视口/互写（42 PASS） |
| 2 | mobile（AC-DEL-07 完整流程） | **部分** | `e2e-m5b.mjs` 手机 390×844：Today → 课程 → 课时 → 笔记 → 设置均可打开，Today/设置无横向溢出（截图 07–09）；完整端到端 AC-DEL-07 属最终交付审计（U-3） |
| 3 | classes（AC-SU-09/AC-SRC-08） | **失败** | 见 D-M5B-5：`POST /api/companion/subjects/:id/share` 404、无 `/app/class/*` 路由；PR #105（DEV-124，`CONFLICTING`）/ #107（DEV-125，`OPEN`）未合入；课程主页仅有单用户 class 面板 |
| 4 | Moodle（AC-SRC-08/AC-HOST-05） | **unknown** | 代码对照（verified by read）：Integrations 含 Moodle 条目，`integrations/api.ts:87-90` 同步返回 `not_configured`「Moodle sign-in is not set up on this instance…」；无真实 Moodle 账号/后端连接（U-4；Operator 提供 Moodle key/SSO 并接入后端后复验） |
| 5 | timetable links（日历链接导入课表，AC-SRC-08/AC-PLN） | **通过** | `m5b-acceptance.test.ts` HOST-11 探针：`POST /api/companion/ingest/ics` → 200，生成课程 `M5B Maths` 与 `kind:'ics'` 连接；`m4-gaps.test.ts:800-1080` 覆盖多事件/幂等/更新/网络源（全套件通过） |
| 6 | narration and speaking practice（AC-AI-14） | **部分**（↑ 失败） | 服务端 TTS/STT/coach/dialogue 契约与未配置原因通过（§2 `AC-AI-14/15`）；无真实 TTS/STT（U-2）；块内重试/设置动作与能力设置页等 DEV-125（D-M5B-3）；O-1 持久化观察项 |
| 7 | search across everything（AC-SRC-01..03） | **通过** | `e2e-m5b.mjs`：`Ctrl+K` 打开 `Search` 对话框，输入 `memory` 返回 10 条命中（截图 06）；`m5b-acceptance.test.ts`：`GET /api/search?q=memory` 200，分组 `courses/lessons/content/materials` |
| 8 | backups（AC-EXP-04..06） | **通过** | `m4b` 全链路（备份 zip/恢复/删除/迁移）通过并在全 web 套件运行；`m5b-acceptance.test.ts` HOST-11 探针确认 `POST /api/data/backup` → 202 job |
| 9 | AI with no setup（自托管等价：自配模型服务完成全部 AI 功能，AC-AI-19/AC-SET-03） | **部分**（↑ 失败） | 文本对话、课程生成、判分、视觉图片理解与课表照片读取、TTS/STT/图像生成端点均可在 Operator 自配的 OpenAI 兼容服务下工作（fake provider 协议验证；`m5a`/`m5b`）；Operator 实际服务缺 TTS/STT/图像生成（U-2），真实视觉调用未知（U-1）；能力开关 UI 等 DEV-125 |

## 5. unknown 与未执行项（获取方式）

- **U-1 真实视觉 provider 调用（AC-AI-16 / AC-HOST-10）**：本轮以 fake provider 验证完整协议（对话 `image_url`、课表照片导入 `channel:'photo'`、照片资料建课、纯文本/关视觉拒绝）。**未调用 Operator 真实多模态服务**（本环境无 Operator key，零花费）。获取方式：Operator 在 Settings → AI keys 配置其读图模型（custom 服务自动视为 vision ready；preset 可显式开启），用课表照片与对话附件各复跑一次；若真实模型拒绝图片，走 `unsupported_capability` 分支即可判真实服务面。
- **U-2 真实 TTS / STT / 图像生成（AC-AI-12/14/15、HOST-07/08/09）**：Q3 确认 Operator 当前服务不具备；本轮按「未配置 + 原因 + 可重试」验收，服务端/状态机/原因文本已达标，内联动作待 DEV-125。获取方式：Operator 配置具备 TTS（`/audio/speech`）、STT（`/audio/transcriptions`）、图像生成（`/images/generations`）的 OpenAI 兼容服务后，在能力设置中开启并复验真实输出；在此之前真实能力面记 unknown。
- **U-3 AC-DEL-07 手机完整端到端流程**：属最终交付审计（AC-DEL-01..13 另行立项），本轮只提供手机基础流程证据（§4 #2）。
- **U-4 Moodle / Classroom 等真实第三方连接（AC-HOST-11 #4）**：需 Operator 本人账号/授权与后端接入；获取方式同 M4-A U-1/U-3。
- **U-5 并发「同字段后写胜」的 R4 裁定**：`AC-HOST-01` 按 DEV-76 R4 口径判通过；该口径在验收标准中标注「Operator 待确认」，未在本包内重新裁定。

## 6. 证据索引（round 2）

- **报告与测试**：`docs/qa/m5b-acceptance-report.md`、`apps/web/test/m5b-acceptance.test.ts`（22 条，0 `it.fails`）、`apps/web/test/e2e-m5b.mjs`（42 PASS · 3 XFAIL · 0 FAIL）
- **日志**（`docs/qa/m5-b-evidence/`）：
  - `round2-build-env.txt`：基线 SHA `a7f6c57…`、Node/pnpm、构建产物字节数
  - `round2-m5b-acceptance-vitest-run.txt`：22 passed（0 expected fail）
  - `round2-e2e-m5b-run.txt`：42 PASS · 3 XFAIL · 0 FAIL
  - `round2-web-suite-run.txt`：19 files · 280 passed + 3 expected fail
  - `round2-companion-suite-run.txt`：20 files · 315 passed
  - `round2-web-typecheck.txt`：通过
  - 保留 round 1 日志：`build-env.txt`、`m5b-acceptance-vitest-run.txt`、`e2e-m5b-run.txt`、`web-suite-run.txt`、`companion-suite-run.txt`、`web-typecheck.txt`
- **截图**（`docs/qa/m5-b-evidence/`，本轮刷新）：`01-lifecycle-note-desktop.png`、`02-host01-desktop-today.png`、`03-host01-tablet-today.png`、`04-host01-phone-today.png`、`05-hosted-blocks-lesson.png`（含块内未配置原因）、`06-search-desktop.png`、`07-phone-lesson.png`、`08-phone-note.png`、`09-phone-settings.png`
- **转正的 9 条守卫**（`apps/web/test/m5b-acceptance.test.ts`）：AC-CRT-13 exam 生成；AC-CRT-13 能力就绪生成语音/插图；AC-AI-14 TTS（未配置 503 + 配置后合成/缓存/失败重试）；AC-AI-15 transcribe（未配置 503 + 配置后转写/缓存）；AC-AI-14 coach+dialogue；AC-AI-12 illustration 未配置 disabled；AC-AI-12/AC-HOST-08 illustration 生成/存储/水合/计费；AC-AI-16/AC-HOST-10 课表照片视觉导入；AC-DATA-05 转写一次性缓存 + 插图进度/失败/重试。

## 7. 后续复验触发条件（final 收口）

1. **DEV-125（PR #107）合入后**：复跑 `e2e-m5b.mjs`——转正 3 条 XFAIL（音频/对话/插图块内联重试/设置动作）与能力设置页（`GET/PUT /api/capabilities` 开关）验证；补验 `PhotoImport` 图片选择器（O-3）；复验后 `AC-AI-12/14/15/16` 与 `AC-HOST-07/08/09/10` 按最终状态重判（届时若真实服务项仍 unknown，按 Q3 记录获取方式）。
2. **DEV-124（PR #105）合入后**：复验 `POST /api/companion/subjects/:id/share`、公开/分享页与未授权拒绝，推进 `AC-HOST-11` #3（classes）；决定 `AC-HOST-11` 与 `D-M5B-5` 是否关闭。
3. **Operator 配置视觉 / TTS / STT / 图像服务后**：补 U-1/U-2 真实调用证据。
4. **最终交付审计**：`AC-DEL-07` 等（U-3）另单覆盖；本包在 DEV-124/DEV-125 落地并复验后转 `in_review` 交 Operator 确认。
