# M2 验收 A 报告 — 课程库、建课与课时生成（DEV-45）

- **日期**：2026-12-23
- **验收人**：@filter（独立验收，未参与 M2 实现）
- **验收范围**：`docs/product/bilimind-self-hosted-web-acceptance-criteria.md`（PR #4 口径 / 分支 `agent/wire/9b7f707b66eb`）中的 23 条 AC：`AC-HOME-02`、`AC-HOME-06`、`AC-CRS-01/02/04/05/06/07/08`、`AC-CRT-01/02/03/05/06/07/08/09/10/11/12`、`AC-AI-04/05/06`。不含 `AC-CRT-04`（M4）与 `AC-CRT-13`（M5）。
- **主验对象**：main `5df9c1e`（含 M1 全部合入）；本报告分支 `agent/filter/dev-45-m2a-acceptance`（仅测试、证据截图与本报告，不改产品代码）。
- **环境**：Windows 11 Pro for Workstations 10.0.26200 · Node v24.22.2 · pnpm 10.18.1 · Chrome（playwright-core 1.64.1，headless）· 本地 OpenAI 兼容 fake provider（`apps/companion/test/fake-provider.ts`，零花费、零外网）· Docker daemon 不可用 · 无 Operator 真实 provider key。
- **构建对象**：`apps/web/dist/main.cjs`（版本 1.1.0）+ `pnpm --filter @bilimind/web spa` 生成的 SPA。

## 结论

**M2 门槛：未达成。** 23 条 AC：**通过 21 · 失败 2 · unknown 0**（AC-CRT-06、AC-CRT-09 引用子项）。两处失败都由后端建课/课时写入链路引起，不涉及 M1 回归：

1. **D-1（P2）**：聊天建课生成的课程永远 `allows_code=false`，`code` 块既不会被提示词要求，也会被 `stripCode` 剥离 → AC-CRT-06 只覆盖 **18/19** 类块。
2. **D-2（P2）**：上传资料经聊天建课后，课时 writer 拿不到任何 grounding chunks → 生成的课时块没有 `source_material_ids`/引用 → AC-CRT-09 的"引用/来源可定位"子项不成立。

其余 21 条（含 `AC-CRS-01/02/04–08`、`AC-CRT-01/02/03/05/07/08/10/11/12`、`AC-HOME-02/06`、`AC-AI-04/05/06`）在本包口径下通过；其中 `AC-CRT-03` 有保留（见 O-2）。

- **回归基线**：`pnpm typecheck` ✓；`pnpm test`：engine 207 passed / 3 skipped，companion 192 passed，cli 12 passed，web **49 passed / 2 expected fail**（51，其中 2 expected fail 即 D-1、D-2 复现用例）；`e2e-m1` **29/29**；`e2e-m2a` **44/44**；`m2a-acceptance.test.ts` **18 passed / 2 expected fail**（20）。一次全量运行中既有 companion 用例超时一次（见 O-7），单独复跑 companion 192/192 通过。
- **缺陷未修根因**：按 issue 口径只给 repro + 期望/实际 + 复现用例；`it.fails` 钉住两处缺陷的期望行为，修复后改为普通 `it()` 即可。

## 1. 验证环境与命令（可复现，main `5df9c1e`）

```sh
pnpm install --frozen-lockfile
pnpm typecheck
pnpm --filter @bilimind/web spa
pnpm --filter @bilimind/web build
pnpm test                                    # web: 49 passed | 2 expected fail (51)
node apps/web/test/e2e-m1.mjs                # 29/29 PASS（M1 基线回归）
node apps/web/test/e2e-m2a.mjs               # 44/44 PASS（本 PR 新增浏览器 E2E）
pnpm --filter @bilimind/web exec vitest run test/m2a-acceptance.test.ts   # 18 passed | 2 expected fail
```

- **浏览器 E2E** `apps/web/test/e2e-m2a.mjs`：启动真实 `apps/web/dist/main.cjs`（带 `--require` 重定向 shim，把 `api.deepseek.com`/`openrouter.ai` 指向本地 fake provider），用 Chromium 驱动桌面 1440×900、平板 768×1024、手机 390×844 三视口。每次运行保存 28 张截图至 `docs/qa/m2a-evidence/`。
- **API 级回归** `apps/web/test/m2a-acceptance.test.ts`：通过 `createWebHost`（真实 web host + SQLite + 鉴权 + 路由）与 `providerBaseUrl` 指向 fake provider，覆盖 20 个用例（含 2 个 `it.fails` 缺陷复现）。
- **口径**：19 类块 = `packages/core/src/blocks.ts` `ENABLED_TYPES`(22) − `writer.ts` `NEEDS_VOICE`(3)（`audio`/`speaking`/`dialogue`）。`expandSchema` 单课时最多 12 块（`packages/engine/src/prompts/expand.ts:196`），故 19 类分布在 3 个课时中验证。
- **未执行**：真实 Operator provider key 的实网调用（无 key，不产生费用）；Docker/HTTPS（M1 起即 unknown）。

## 2. 23 条 AC 判定矩阵

证据链接约定：`e2e-m2a` = `apps/web/test/e2e-m2a.mjs`（括号内为该脚本 PASS 断言原文缩写）；`api-m2a` = `apps/web/test/m2a-acceptance.test.ts`（用例名）；截图位于 `docs/qa/m2a-evidence/`。

| AC | 优先级 | 判定 | 证据 | 备注 |
|---|---|---|---|---|
| AC-HOME-02 | P0 | 通过 | `e2e-m2a`（new task appears；completed task + due deadline after refresh；postponing removes it）；`api-m2a`「Today reflects a created, completed and postponed task on refresh」；截图 21、22 | 新建→勾选完成→刷新仍在→延期到明天后从今日移除；到期截止 `Quiz 1` 出现在 Today |
| AC-HOME-06 | P0 | 通过 | `e2e-m2a`（Today Ask Bili returns an answer；answer saved and reopens；provider failure shows error + retry action；retry returns real answer）；截图 23–25 | 经 fake provider；Today 的 Ask 进入 `/app/chat?q=…`，刷新后回答仍在；provider 500 → 错误 + Try again → 重试成功 |
| AC-CRS-01 | P0 | 通过 | `e2e-m2a`（library lists cover/group/status；list↔cards view switch；search filters；no-match empty state；group by group name）；截图 01、02、06 | 搜索框按官方规则仅在课程数 >6 时出现（`courses/index.vue:256`），用例用 7 门课验证过滤/空态 |
| AC-CRS-02 | P0 | 通过 | `e2e-m2a`（course home renders title/summary/path/topics；path shows completed lesson state）；`api-m2a`「a completed lesson marks the course path state…」（子主题顺序 + `estimated_minutes`）；截图 07、10b | 课程首页 Progress（0/3 → 1 of 3 lessons done）、Path/List 视图、主题顺序与时长 |
| AC-CRS-04 | P0 | 通过 | `e2e-m2a`（Edit 草案对话框；rename persists across reload）；`api-m2a`「creates a course from scratch, edits fields, groups, archives/restores and deletes it cleanly」；截图 04、06 | 重命名 → 刷新保留；API 验证 title/color/group_name 写入与持久化 |
| AC-CRS-05 | P0 | 通过 | `e2e-m2a`（archive removes from active shelf；kept under Archived；restore puts back；delete removes from library and server）；`api-m2a` 同上（archive/restore/delete）；截图 18、20 | 归档默认折叠在 Archived 分组下，展开后可找回；删除后服务端 subjects 列表无残留 |
| AC-CRS-06 | P0 | 通过 | `e2e-m2a`（delete opens official confirm dialog；cancelling keeps the course）；截图 19 | 对话框列出将随之删除/保留的内容；Keep it 后课程与数据不变 |
| AC-CRS-07 | P0 | 通过 | `e2e-m2a`（course path shows completed lesson state after refresh）；`api-m2a`「course path status marks and lesson progress/time persist across reload, re-login and host restart」 | 完成课时后课程路径 `1 of 3 lessons done` + 状态词（Read/Checked）；`skipped`/`completed` 经重登与 host 重启保留 |
| AC-CRS-08 | P0 | 通过 | `e2e-m2a`（12 blocks render；completion + blocks persist after reload；phone sees same blocks and Completed）；`api-m2a` 同上进度用例；截图 09、09b、10、16 | 学时进度、学习时间（`time_spent_seconds`）、完成状态写入并在刷新/重登/重启/多端保留 |
| AC-CRT-01 | P0 | 通过 | `e2e-m2a`（chat drafts course with path/topics/pace；draft not a course until confirmed；Edit dialog；confirming creates course）；`api-m2a`「a chat proposal creates a real course only when confirmed…」「revising the draft…」；截图 03、04、05 | 确认前课程库只有样例；`message_id` 重复确认返回同一课程；草案可继续编辑/放弃；修改后重新起草替换草案 |
| AC-CRT-02 | P0 | 通过 | `e2e-m2a`（sentence 含水平/截止/周时长 → 草案含 pace "…min a week"）；`api-m2a`「the generated plan and pace follow the parameters…」（120 vs 300 分钟 → `5 × 25` vs `12 × 25 min a week`；prompt 携带 TODAY 与学习者原句；修改参数走 `THE CURRENT DRAFT` + `THE CHANGE THEY ASKED FOR`） | 路径/天数/时长随参数由模型输出；步伐句与修订链路为本端真实逻辑 |
| AC-CRT-03 | P0 | 通过（有保留，见 O-2） | `api-m2a`「uploads parseable material types, reads them when proposing, and refuses unreadable types with a reason」 | PDF/DOCX/PPTX/MD/TXT 上传后被 propose 读取并进入模型 prompt（`source.read=true`）；图片/音频/视频/XLSX 可作附件但 `read=false`；仅图片提案 → 422 明确拒绝；HTML 上传即 422 明确拒绝（不静默失败） |
| AC-CRT-05 | P0 | 通过 | `e2e-m2a`（drafting steps + 进度态；failed state 保留可重试；interrupt 恢复）；`api-m2a`（`message_id` 幂等；revision；interrupted restart）；截图 03、08、09、13 | 引导→草案→编辑→确认→生成→失败重试全链路可交互；刷新/中断不重复创建课程、不丢已确认内容 |
| AC-CRT-06 | P0 | **失败** | `api-m2a`「generates every enabled non-voice block type across lessons and delivers their data intact」（18/19）；`api-m2a` `it.fails`「generates a code block…（D-1）」；`e2e-m2a`（12 blocks render，含 key_points/example/analogy/walkthrough/checklist/project/diagram/timeline/comparison/reference_table/flashcards）；截图 09、09b、14 | **19 类中 `code` 缺失**：聊天建课课程固定 `allows_code=false`，提示词不提供 code 格式且 writer 剥离之（D-1） |
| AC-CRT-07 | P0 | 通过 | `e2e-m2a`（Edit；rewrite；History lists generated + rewritten；preview diff；restore persists）；`api-m2a`「rewriting one block…records history…restore」「editing the lesson by hand…diff in history」「regenerating…keeps old revision and answered questions」；截图 11、12 | 查看/编辑/重写/重新生成/历史差异/恢复均生效并持久化 |
| AC-CRT-08 | P0 | 通过 | `e2e-m2a`（RewriteDialog 打开；仅该块变化；保存并跨刷新保留）；`api-m2a`「rewriting one block changes only that block…」；截图 11 | 改写 analogy 块后其余块逐字段相等；`instructions` 进入改写记录（summary 含 "simpler"） |
| AC-CRT-09 | P0 | **失败（引用子项）** | `api-m2a`「lesson attachments and annotations persist and can be downloaded after a restart」（附件上传/下载/标注跨重启保留）；`api-m2a` 交互块与作答（quiz 提交判分）；`api-m2a` `it.fails`「a course made from an uploaded PDF writes lessons that cite the material（D-2）」 | 附件/标注/交互块通过；**上传资料建的聊天课程生成的课时无 `source_material_ids`/引用**，"引用/来源可定位"不成立（D-2）；audio/video/illustration 等属 M5/禁用类型不在本包 |
| AC-CRT-10 | P0 | 通过 | `e2e-m2a`（reload、re-login 后完成态保留；phone/tablet 同课程同课时同完成态）；`api-m2a` 进度跨 host 重启；截图 16、16b、17 | 两设备同一实例；完成态、块内容、学习时间一致 |
| AC-CRT-11 | P0 | 通过 | `e2e-m2a`（in-progress state；failure reason "Needs another go" + DeepSeek HTTP 500；steer 重试成功）；`api-m2a`「a failed generation says why, can be retried, and a failed regenerate keeps the lesson」；截图 13、14 | 耗时显示真实进行态（Writing/进度）；失败给明确原因、旧课时不丢；O-1 记录"Try again"按钮被 `Write it yourself` 分支遮蔽，重试经引导输入框仍可用 |
| AC-CRT-12 | P0 | 通过 | `e2e-m2a`（reload mid-generation recovers；服务端 node ready 12 blocks）；`api-m2a`「an interrupted generation is recovered after a restart and can be retried without corruption」（关停 host 中断流式生成→重启后 `stub/queued` 无半写块→重试 ready 9 块、课程完整）；截图 15 | 刷新/断流中断后可恢复或重试，不产生损坏结构 |
| AC-AI-04 | P0 | 通过 | `api-m2a`「uploads parseable material types…」（5 类文件内容提取进入 prompt）；「extracts a date from pasted text only after the user confirms…」；「reads an exam timetable PDF…」（`ingest/file`） | 贴文/考试时间表 PDF → 待确认 signal（`inbox_count` 计入）；`signals/:id/apply` 前 deadlines 为空，确认后生成截止；证据保留原文 quote |
| AC-AI-05 | P0 | 通过 | 同 AC-CRT-01 / AC-CRT-02 证据（草案→可编辑→确认创建；参数变化与修订重生成） | — |
| AC-AI-06 | P0 | 通过 | 同 AC-CRT-07 / AC-CRT-08 证据（单块改写、整课重新生成、手改、历史恢复；E2E 与 API）；`api-m2a` `it.fails` D-1 备注 | 改写/扩写/重写/重新生成经 fake provider 验证链路；`code` 类块因 D-1 无法生成故其改写不可达 |

**计数**：通过 21 · 失败 2 · unknown 0。

## 3. 缺陷清单（不修根因，交 @trigger 路由 owner）

### D-1（P2，owner 建议 @valve；产品口径 @wire）— 聊天建课课程无法生成 `code` 块，AC-CRT-06 失败（18/19）

- **复现**：`api-m2a` 用例「generates a code block in a course created from chat (defect D-1: allows_code is never set)」（`it.fails`，已落盘）；或按 `AC-CRT-01` 从聊天建课 → 对任一步骤点 `Write this lesson`，模型返回 `code` 块，最终 `/api/nodes/:id` 的 blocks 中无 `code`。浏览器 E2E 中「Ordering food」类课时同样只得到其余块。
- **期望**：按 `ENABLED_TYPES − NEEDS_VOICE` 的 19 类块都能在生成课时中出现并渲染（本包口径）。
- **实际**：只出现 18 类；`code` 从不出现。`/api/courses/:id` 中 `allows_code` 恒为 `false`。
- **根因（推断，已复核代码路径）**：
  1. `apps/companion/overlay/shell/src/api/lessons/path.ts:32`：`courseFor()` 为所有聊天建课生成课程硬编码 `allows_code: false`；`propose.ts` 的 `PROPOSAL_SCHEMA`/`createCourse` 无 `allows_code` 字段或设置入口。
  2. `packages/engine/src/prompts/expand.ts:62-66`：`!allowsCode` 时从可选格式与题型中移除 `code`，且仅 `allowsCode` 时提示模型写 code 练习。
  3. `apps/companion/overlay/shell/src/api/lessons/writer.ts:313` 与 `packages/engine/src/normalise/lesson.ts:134` `stripCode()`：非 coding 课程剥离模型返回的 `code` 块与 code 题。
  4. 仓库中只有文件夹建课路径（`lessons/folder.ts:79`，AC-CRT-04 / M4）会把 `allows_code` 设为 `true`。
- **影响**：AC-CRT-06（P0）失败；编程类聊天课程无法得到代码练习，连带 AC-CRT-07/08（改写 code 块）、AC-CRT-09（代码交互内容）、AC-AI-06（code 块重新生成）在该类课程上不可达。
- **回归守卫**：`apps/web/test/m2a-acceptance.test.ts` 的 `it.fails` 用例（修复后改 `it()` 并把 19 类断言恢复为 `ALL_BLOCK_TYPES`）。

### D-2（P2，owner 建议 @valve；AC 解释 @wire）— 上传资料建的聊天课程，生成的课时无来源引用，AC-CRT-09 引用子项失败

- **复现**：`api-m2a` 用例「a course made from an uploaded PDF writes lessons that cite the material（D-2）」（`it.fails`，已落盘）。步骤：上传含文字的 PDF → `POST /api/companion/courses/propose`（`item_ids`）→ `POST /api/companion/courses`（带 `item_ids`）→ `POST /api/companion/topics/:id/lesson` → `POST /api/courses/:id/expand` → 完成后 `GET /api/nodes/:id`。
- **期望**：课时块带有指向该资料的 `source_material_ids`（渲染引用并可定位回源）。
- **实际**：`proposed.sources` 标记 `read: true`（提案阶段确实读了 PDF），但生成后的 `node.blocks` 全部 `source_material_ids: null`，writer 的 prompt 中无 grounding 段落；PDF 被移入课程 Materials，但课程 `course.folder` 为空。
- **根因（推断，已复核）**：`createCourse`（`ask/propose.ts:467+`）只把 `item_ids` 挂到 subject，不建立课程 chunks；`handler.ts:176` 的 writer `chunksFor` 指向 `lessons/folder.ts:182-183` `chunksForLesson()`，其中 `if (!course.folder) return []`，仅文件夹建课（M4）有 chunks；`writer.ts:188-196` `briefOf()` 据此把课程当 `topic` 源，`expandUser` 无材料节选。
- **影响**：AC-CRT-09 "引用/来源可定位" 对 M2 聊天建课（含由上传资料建课）不成立；"从上传资料建课"的课时内容也未基于资料（只基于标题/摘要）。若 @wire 认定该引用子项仅适用于 M4 文件夹建课（AC-CRT-04），请在 AC 口径中注明，本条可降级为 M4 前置缺口。
- **回归守卫**：`apps/web/test/m2a-acceptance.test.ts` 同用例（修复后改 `it()`）。

## 4. 观察项（不阻塞，均非 M2 新代码引入或属官方既有行为）

- **O-1（P3，UI 死分支，上游 exported）**：失败课时状态卡的 `Try again` 按钮不可达。`apps/companion/exported/app/components/workspace/NodeView.vue:1275-1291` 中 `canWriteYourself`（`author && (stub||failed)`，L373-375）的 `v-if` 先于 `v-else-if="node.status === 'failed' && author"`，失败时渲染的是 `Write it yourself`；重试仍可通过状态卡下方 "How should it be written? Optional" 输入框回车触发 `player.expand()`（E2E 即以此路径验证 AC-CRT-11）。建议 @palette 改为并列条件或调换顺序。
- **O-2（P3，AC-CRT-03 保留）**：上传格式口径不完全一致：文件选择器列出 `.html/.htm`（`companion/create.ts:156-163`），但服务端 `sniff()`（`overlay/shell/src/api/files.ts:36-39`）因防脚本注入拒绝 HTML，返回 422「We cannot attach that kind of file. PDFs, images, audio, video, Office documents, text and zip files are fine.」；XLSX/CSV 可上传但不可读（`read:false`）；图片/音频/视频同样 `read:false`（文本模型不读），仅图片提案报 422「We couldn't read anything in what you attached…」——均显式失败、无静默丢内容，但未像 `proof/routes.ts:20` 的 `NO_PHOTOS` 那样给出"需视觉模型/改用其他格式"的替代建议。建议 @wire/@palette 统一文案与选择器。
- **O-3**：课程库 "Find a course" 输入框仅在课程总数 >6 时渲染（`pages/app/courses/index.vue:256`，官方 exported 行为）；E2E 以 7 门课验证搜索/空态。
- **O-4**：课程页多标签会随导航累积（课时标签持久保留在 DOM），属官方多标签行为，不影响持久化与断言。
- **O-5**：`expandSchema` 单课时最多 12 块（`packages/engine/src/prompts/expand.ts:196`），19 类块覆盖必须跨课时验证；本条为口径说明。
- **O-6**：今日 Ask Bili 与聊天失败重试走 provider 500 → 错误文案 + `Try again`，重试复用同一条用户消息成功；验证经 fake provider。
- **O-7（既有测试时序 flake，非本 PR）**：一次全量 `pnpm test` 中现有 companion 用例「sends the open draft to the model and revises it in place」（`apps/companion/test/lessons.test.ts:150`）报 `Test timed out in 15000ms`；随后单独复跑 `pnpm --filter @bilimind/companion test` **192/192** 通过，另两次全量运行该用例也通过。推断为 Windows 高负载下既有 15s 超时余量不足（非 M2-A 改动，本 PR 未触碰 companion 代码）；建议 @merge 关注该用例超时余量。

## 5. unknown 清单

| # | 项 | 关联 | 原因 | 获取方式 |
|---|---|---|---|---|
| U-1 | 真实 Operator provider（DeepSeek/OpenRouter 真实 key）下的起草/生成/改写输出质量与计费 | AC-AI-04/05/06 质量面（本包按 issue 口径以 fake provider 验证链路，判定不含输出质量） | 环境无 Operator key；不产生费用 | Operator 在 Settings → AI key 录入真实 key → 走一遍建课→生成→改写，核对 Spending 账本与实际输出 |
| U-2 | 文件夹/多资料建课下的 source chunks、引用与 `allows_code` 判定 | AC-CRT-04（M4，不在本包）；与 D-1/D-2 的边界 | 属 M4 范围 | 在 M4 验收时按 `AC-CRT-04` 复验；届时确认 D-1/D-2 修复是否覆盖聊天建课路径 |

## 6. 证据索引

- **浏览器 E2E（本 PR 落盘）**：`apps/web/test/e2e-m2a.mjs`（44 项检查；`node apps/web/test/e2e-m2a.mjs`）。覆盖：课程库卡片/列表/搜索/分组/归档/恢复/删除确认与取消、聊天起草→编辑→确认创建、课程首页与路径、课时生成（进行态/12 块渲染/完成态）、单块改写（三块不变+刷新保留）、History 预览与恢复、失败原因与重试、生成中断刷新恢复、手机 390 与平板 768 多端一致、Today 任务新建/完成/延期/到期、Today Ask Bili 与 provider 失败重试、0 外部请求。
- **API 级回归（本 PR 落盘）**：`apps/web/test/m2a-acceptance.test.ts`（20 用例：18 通过 + 2 `it.fails` 缺陷复现）。覆盖：草案确认与幂等、修订、步伐参数、19 类块（18 类通过 + D-1）、语音类块剔除、单块改写与历史恢复、手改乐观锁、重新生成保留历史答题、失败原因与重试、host 中断恢复、课程 CRUD/分组/归档/删除、进度与学习时间跨重登/重启、5 类文件解析与不可读类型拒绝、贴文/考试时间表 PDF 的待确认提取、附件与标注跨重启下载、Today 任务与截止同步。
- **截图**：`docs/qa/m2a-evidence/`（28 张，`e2e-m2a` 每次运行时生成；编号：01 课程库卡片、02 列表视图、03 草案卡片、04 编辑草案、05 创建成功、06 分组、07 课程首页、08 课时存根、09/09b 生成课时块（上/下）、10 完成态、10b 课程路径完成态、11 单块改写后、12 History 预览、13 失败状态卡、14 重试成功、15 中断刷新恢复、16/16b 手机、17 平板、18 归档区、19 删除确认、20 删除后、21 Today 任务、22 Today 刷新后、23 Ask Bili 回答、24 聊天 provider 错误、25 重试成功）。
- **既有测试基线**：`pnpm test` 全绿；`node apps/web/test/e2e-m1.mjs` 29/29。

## 7. 合并状态与后续

1. 本报告分支 `agent/filter/dev-45-m2a-acceptance` 基于 main `5df9c1e`，仅新增 `apps/web/test/e2e-m2a.mjs`、`apps/web/test/m2a-acceptance.test.ts`、`docs/qa/m2a-evidence/` 与本报告；合并归 Operator。
2. E2E 未接入 CI（`ci.yml` 未改，避免超出 @filter 代码范围与 @merge 管线范围）；如需接入，由 @merge 决定在 `web-smoke` 增加 `node apps/web/test/e2e-m2a.mjs`（同 `e2e-m1` 在无浏览器环境 SKIP）。
3. D-1、D-2 修复并合入后：把 `m2a-acceptance.test.ts` 两处 `it.fails` 改回 `it()`，19 类断言恢复为 `ALL_BLOCK_TYPES`，重跑 `m2a-acceptance.test.ts`、`e2e-m2a.mjs`、`e2e-m1.mjs`、`pnpm test` 后更新本报告判定。
