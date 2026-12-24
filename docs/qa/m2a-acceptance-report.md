# M2 验收 A 报告 — 课程库、建课与课时生成（DEV-45）

- **日期**：2026-12-23（首轮验收）；**2026-12-24 复验**（D-1 / D-2 修复复验，PR #24）
- **验收人**：@filter（独立验收，未参与 M2 实现）
- **验收范围**：`docs/product/bilimind-self-hosted-web-acceptance-criteria.md`（已含 Q6 切片口径，PR #4/#5 已入 main）中的 23 条 AC：`AC-HOME-02`、`AC-HOME-06`、`AC-CRS-01/02/04/05/06/07/08`、`AC-CRT-01/02/03/05/06/07/08/09/10/11/12`、`AC-AI-04/05/06`。不含 `AC-CRT-04`（M4）与 `AC-CRT-13`（M5）。
- **主验对象（复验）**：main `b03d324` + **PR #24** 分支 `agent/valve/dev-45-m2a-fixes`（`8cc601d`，D-1/D-2 修复）合并入 **PR #16** 分支 `agent/filter/dev-45-m2a-acceptance`（`5053d63` 为 #24 merge；本轮提交为 #16 新 head）。
- **状态声明**：**PR #24 与 PR #16 均未合入 main；GitHub Actions 当前在仓库级被停用，新 head 无 CI 运行**——本报告全部结论基于本地构建与本地复验（含 fake provider 与 Chromium headless），**无 CI 证据**；合并顺序与合并归 Operator。
- **环境**：Windows 11 Pro for Workstations 10.0.26200 · Node v24.22.2 · pnpm 10.18.1 · Chrome（playwright-core 1.64.1，headless）· 本地 OpenAI 兼容 fake provider（`apps/companion/test/fake-provider.ts`，零花费、零外网）· Docker daemon 不可用 · 无 Operator 真实 provider key。
- **构建对象**：`apps/web/dist/main.cjs`（版本 1.1.0，4774 KB）+ `pnpm --filter @bilimind/web spa` 生成的 SPA。

## 结论

**M2 门槛：达成（复验，23/23 通过）** —— 23 条 AC：**通过 23 · 失败 0 · unknown 0**。前提是 **PR #24 随 #16 一并合入**（当前两者均未入 main，无 CI 证据，见上）。

- 首轮失败的 2 条 P0 已由 PR #24（`8cc601d`）修复并逐条复验通过：
  - **D-1（已修复）**：`code` 块现可在聊天建课课程中生成并渲染 —— AC-CRT-06 由 18/19 → **19/19**；e2e 浏览器中代码块（Exercise / JavaScript / 编辑器 / checks / Run）正常渲染。
  - **D-2（已修复）**：上传资料建的聊天课程现建 grounding chunks；writer prompt 携带 `MATERIAL EXCERPTS` 与 PDF 原文，生成与单块改写均保留 `source_material_ids` —— **AC-CRT-09 引用子项通过**。
- 复验统计（本地，2026-12-24）：`pnpm typecheck` ✓（6 包）；`pnpm test` 全绿（core 55、player 73、engine 207 passed / 3 skipped、cli 12、companion **199/199**、web **51/51**）；`e2e-m1` **29/29**；`e2e-m2a` **44/44**；`m2a-acceptance.test.ts` **20/20**（两处 `it.fails` 已改回 `it()`，19 类断言恢复 `ALL_BLOCK_TYPES`）。
- 观察项 O-1..O-7 仍记录在案（均不阻塞）；unknown 剩 U-1（真实 provider 输出质量，无 Operator key）与 U-2（M4 文件夹建课路径，不在本包）。

## 1. 验证环境与命令（可复现，PR #16 分支含 PR #24 合并）

```sh
pnpm install --frozen-lockfile
pnpm typecheck                                  # 6 包全部 Done
node apps/companion/scripts/merge.mjs           # overlay/exported -> merged/
pnpm --filter @bilimind/web spa
pnpm --filter @bilimind/web build               # dist/main.cjs 4774 KB
pnpm test                                       # core 55 · player 73 · engine 207 (+3 skipped) · cli 12 · companion 199 · web 51
node apps/web/test/e2e-m1.mjs                   # 29/29 PASS（M1 基线回归）
node apps/web/test/e2e-m2a.mjs                  # 44/44 PASS（本 PR 浏览器 E2E）
pnpm --filter @bilimind/web exec vitest run test/m2a-acceptance.test.ts   # 20/20 PASS
```

- **复验基线**：首轮在 main `5df9c1e`；本轮在 PR #16 分支上先合入 main（`e8ca3ea`，含 `b03d324` DEV-47 修复与 PR #4/#5 文档）再合入 PR #24（`5053d63`，`8cc601d`），在合并态上重建 `merged/`、SPA 与 web host 后复跑全部命令。PR #16 当前 diff 含 PR #24 的修复提交，待 #24 入 main 后 #16 仅余测试、证据与本报告。
- **浏览器 E2E** `apps/web/test/e2e-m2a.mjs`：启动真实 `apps/web/dist/main.cjs`（带 `--require` 重定向 shim，把 `api.deepseek.com`/`openrouter.ai` 指向本地 fake provider），用 Chromium 驱动桌面 1440×900、平板 768×1024、手机 390×844 三视口；每次运行保存 29 张截图至 `docs/qa/m2a-evidence/`。
- **API 级回归** `apps/web/test/m2a-acceptance.test.ts`：通过 `createWebHost`（真实 web host + SQLite + 鉴权 + 路由）与 `providerBaseUrl` 指向 fake provider，20 个用例全部通过（含 D-1、D-2 回归守卫）。
- **口径**：19 类块 = `ENABLED_TYPES`(22) − `NEEDS_VOICE`(3)（`audio`/`speaking`/`dialogue`）；`expandSchema` 单课时最多 12 块，故 19 类分布在 3 个课时（API）/ 2 个课时（E2E：12 块 + 10 块，第 10 块为 `code`）中验证。
- **未执行**：真实 Operator provider key 的实网调用（无 key，不产生费用）；Docker/HTTPS（M1 起即 unknown）；CI（仓库级停用）。

## 2. 23 条 AC 判定矩阵（复验）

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
| AC-CRS-08 | P0 | 通过 | `e2e-m2a`（12 blocks render；10 blocks incl. code render；completion + blocks persist after reload；phone sees same blocks and Completed）；`api-m2a` 同上进度用例；截图 09、09b、10、14、14b、16 | 学时进度、学习时间（`time_spent_seconds`）、完成状态写入并在刷新/重登/重启/多端保留；M2 已启用 19 类块完整渲染 |
| AC-CRT-01 | P0 | 通过 | `e2e-m2a`（chat drafts course with path/topics/pace；draft not a course until confirmed；Edit dialog；confirming creates course）；`api-m2a`「a chat proposal creates a real course only when confirmed…」「revising the draft…」；截图 03、04、05 | 确认前课程库只有样例；`message_id` 重复确认返回同一课程；草案可继续编辑/放弃；修改后重新起草替换草案 |
| AC-CRT-02 | P0 | 通过 | `e2e-m2a`（sentence 含水平/截止/周时长 → 草案含 pace "…min a week"）；`api-m2a`「the generated plan and pace follow the parameters…」（120 vs 300 分钟 → `5 × 25` vs `12 × 25 min a week`；prompt 携带 TODAY 与学习者原句；修改参数走 `THE CURRENT DRAFT` + `THE CHANGE THEY ASKED FOR`） | 路径/天数/时长随参数由模型输出；步伐句与修订链路为本端真实逻辑 |
| AC-CRT-03 | P0 | 通过（有保留，见 O-2） | `api-m2a`「uploads parseable material types, reads them when proposing, and refuses unreadable types with a reason」 | PDF/DOCX/PPTX/MD/TXT 上传后被 propose 读取并进入模型 prompt（`source.read=true`）；图片/音频/视频/XLSX 可作附件但 `read=false`；仅图片提案 → 422 明确拒绝；HTML 上传即 422 明确拒绝（不静默失败） |
| AC-CRT-05 | P0 | 通过 | `e2e-m2a`（drafting steps + 进度态；failed state 保留可重试；interrupt 恢复）；`api-m2a`（`message_id` 幂等；revision；interrupted restart）；截图 03、08、09、13 | 引导→草案→编辑→确认→生成→失败重试全链路可交互；刷新/中断不重复创建课程、不丢已确认内容 |
| AC-CRT-06 | P0 | **通过（19/19，复验）** | `api-m2a`「generates every enabled non-voice block type across lessons and delivers their data intact」（`ALL_BLOCK_TYPES` 19/19）；`api-m2a`「generates a code block in a course created from chat (D-1 guard)」；`e2e-m2a`（12 blocks render；retry produces 10 blocks incl. code）；截图 09、09b、14、**14b**（代码块 Exercise/编辑器/checks 实际渲染） | 首轮 18/19 → 复验 19/19；`allows_code=true` 且非编程课 `code_language=null` 时 `code` 作为可选块保留，编程课另走 `decideAllowsCode` |
| AC-CRT-07 | P0 | 通过 | `e2e-m2a`（Edit；rewrite；History lists generated + rewritten；preview diff；restore persists）；`api-m2a`「rewriting one block…records history…restore」「editing the lesson by hand…diff in history」「regenerating…keeps old revision and answered questions」；截图 11、12 | 查看/编辑/重写/重新生成/历史差异/恢复均生效并持久化 |
| AC-CRT-08 | P0 | 通过 | `e2e-m2a`（RewriteDialog 打开；仅该块变化；保存并跨刷新保留）；`api-m2a`「rewriting one block changes only that block…」「D-2 guard」（改写后仍携带 `MATERIAL EXCERPTS` 且保留 `source_material_ids [1]`）；截图 11 | 改写 analogy 块后其余块逐字段相等；`instructions` 进入改写记录（summary 含 "simpler"） |
| AC-CRT-09 | P0 | **通过（复验）** | `api-m2a`「lesson attachments and annotations persist and can be downloaded after a restart」（附件上传/下载/标注跨重启保留）；「a course made from an uploaded PDF grounds its lessons in the material and keeps citations (D-2 guard)」（prompt 含 `MATERIAL EXCERPTS` + PDF 原文 `Hash tables resolve collisions with chaining.`；生成与改写块 `source_material_ids=[1]`）；`e2e-m2a` 14b 代码块渲染（Exercise / checks / Run）；`e2e-m2a` 交互块与作答 | 首轮失败点为引用子项；复验中上传资料→建课→生成/改写→引用保留全链路通过；audio/video/illustration 等属 AC-CRT-13（M5） |
| AC-CRT-10 | P0 | 通过 | `e2e-m2a`（reload、re-login 后完成态保留；phone/tablet 同课程同课时同完成态）；`api-m2a` 进度跨 host 重启；截图 16、16b、17 | 两设备同一实例；完成态、块内容、学习时间一致 |
| AC-CRT-11 | P0 | 通过 | `e2e-m2a`（in-progress state；failure reason "Needs another go" + DeepSeek HTTP 500；steer 重试成功并得到含 code 的 10 块课时）；`api-m2a`「a failed generation says why, can be retried, and a failed regenerate keeps the lesson」；截图 13、14、14b | 耗时显示真实进行态（Writing/进度）；失败给明确原因、旧课时不丢；O-1 记录"Try again"按钮被 `Write it yourself` 分支遮蔽，重试经引导输入框仍可用 |
| AC-CRT-12 | P0 | 通过 | `e2e-m2a`（reload mid-generation recovers；服务端 node ready 12 blocks）；`api-m2a`「an interrupted generation is recovered after a restart and can be retried without corruption」（关停 host 中断流式生成→重启后 `stub/queued` 无半写块→重试 ready 9 块、课程完整）；截图 15 | 刷新/断流中断后可恢复或重试，不产生损坏结构 |
| AC-AI-04 | P0 | 通过 | `api-m2a`「uploads parseable material types…」（5 类文件内容提取进入 prompt）；「extracts a date from pasted text only after the user confirms…」；「reads an exam timetable PDF…」（`ingest/file`） | 贴文/考试时间表 PDF → 待确认 signal（`inbox_count` 计入）；`signals/:id/apply` 前 deadlines 为空，确认后生成截止；证据保留原文 quote |
| AC-AI-05 | P0 | 通过 | 同 AC-CRT-01 / AC-CRT-02 证据（草案→可编辑→确认创建；参数变化与修订重生成） | — |
| AC-AI-06 | P0 | 通过 | 同 AC-CRT-07 / AC-CRT-08 证据（单块改写、整课重新生成、手改、历史恢复；含 `code` 块可生成、D-2 改写保留引用）；E2E 与 API | 首轮 `code` 改写不可达由 D-1 修复解除 |

**计数**：通过 23 · 失败 0 · unknown 0。

### 首轮记录（保留，2026-12-23，main `5df9c1e`）

首轮为 **通过 21 · 失败 2 · unknown 0**：`AC-CRT-06`（`code` 缺失，18/19，D-1）与 `AC-CRT-09` 引用子项（无 grounding chunks，D-2）失败；其余 21 条通过。首轮判定与证据已由本回复验覆盖，缺陷根因与修复对照见 §3。

## 3. 缺陷清单与复验状态（不修根因；修复由 PR #24 交付）

### D-1（P2，owner @valve）— 聊天建课课程无法生成 `code` 块，AC-CRT-06 失败（18/19）— **已修复并复验通过**

- **首轮复现**：`api-m2a` 用例「generates a code block in a course created from chat (D-1 guard)」首轮为 `it.fails`；聊天建课 → 对任一步骤生成 → 模型返回 `code` 块但 blocks 中无 `code`，`/api/courses/:id` 的 `allows_code` 恒 `false`。
- **首轮根因（已验证）**：`lessons/path.ts:32` 为所有聊天建课课程硬编码 `allows_code: false`；`propose.ts` 无 `allows_code` 入口；`packages/engine/src/prompts/expand.ts:62-66` 在 `!allowsCode` 时从可选格式/题型移除 `code` 且不提示 CODE PRACTICE；`writer.ts:313` 与 `normalise/lesson.ts:134` `stripCode()` 剥离 `code` 块；仅文件夹建课（`folder.ts:79`，M4）能设 `allows_code=true`。
- **修复（PR #24，`8cc601d`）**：`lessons/path.ts` 新建聊天课程 `allows_code: true`，用 `decideAllowsCode(…)` 判断编程课程并设 `code_language: 'javascript'`；`expand.ts` 的 CODE PRACTICE 强制提示仅在 `allowsCode && codeLanguage` 时出现，非编程课仅把 `code` 放入可选块；`stripCode` 不再剥离。
- **复验（2026-12-24，本地）**：
  - `api-m2a` 19 类块用例：`missing=[]`（19/19，含 `code`）；D-1 guard 用例通过：`course.allows_code === true`、`code` 块 `instructions_markdown === 'Return the sum.'`。
  - companion 既有 + 新增用例 199/199（含非编程聊天课程 code 可选、编程课程 `code_language=javascript` + CODE PRACTICE 提示）。
  - 浏览器 `e2e-m2a`：Ordering food 课时 10 块（含 code），正文含 `Return the sum.`；截图 `14b-code-block-rendered.png` 显示 Exercise 块（JavaScript、代码编辑器 starter code、checks `adds add(1, 2) 3`、Run 1 check）。
- **回归守卫（本 PR 落盘）**：`apps/web/test/m2a-acceptance.test.ts`「generates every enabled non-voice block type across lessons…」（`ALL_BLOCK_TYPES` 恢复）与「generates a code block in a course created from chat (D-1 guard)」；`e2e-m2a` 的 10 块 + code 文本断言。

### D-2（P2，owner @valve）— 上传资料建的聊天课程生成的课时无来源引用，AC-CRT-09 引用子项失败 — **已修复并复验通过**

- **首轮复现**：上传含文字 PDF（`Hash tables resolve collisions with chaining.`）→ `courses/propose`（`item_ids`）→ `courses`（带 `item_ids`）→ `topics/:id/lesson` → `courses/:id/expand`；`sources.read=true` 但生成 blocks 全部 `source_material_ids: null`，prompt 无 grounding 段落。
- **首轮根因（已验证）**：`createCourse`（`ask/propose.ts:467+`）只把 `item_ids` 挂到 subject，不建立课程 chunks；writer 的 `chunksFor` 指向 `lessons/folder.ts:182-183` `chunksForLesson()`，其中 `if (!course.folder) return []`（仅 M4 文件夹建课有 chunks）；`writer.ts:188-196` 据此把课程当 `topic` 源，`expandUser` 无材料节选。
- **修复（PR #24，`8cc601d`）**：新增 `lessons/grounding.ts` `chunksForCourse()`：有 `course.folder` 走既有 ingest，否则按 subject 挂载的可读 file/recording/page/link 调 `materialReader.sourceChunks()`（引擎 chunker，material_id 从 1 编号）；`handler.ts` 的 writer `chunksFor` 改接 `chunksForCourse`，`writer.ts` 的课时生成与单块改写均 `await` 该 chunks 并传入 prompt（`MATERIAL EXCERPTS`）。
- **复验（2026-12-24，本地）**：
  - `api-m2a`「a course made from an uploaded PDF grounds its lessons in the material and keeps citations (D-2 guard)」通过：expand prompt 含 `MATERIAL EXCERPTS` 与 `Hash tables resolve collisions with chaining.`；生成块 `source_material_ids === [1]`；单块改写 prompt 同样含 `MATERIAL EXCERPTS`，改写后块保留 `source_material_ids === [1]`。
  - companion 新增用例（3 条）199/199 通过，含 rewrite grounding 与编程课程提示。
- **回归守卫（本 PR 落盘）**：上述 D-2 guard 用例（fixture：`LESSON_A` 首块补 `source_material_ids: [1]`，fake 内容与上传 PDF 对应）。
- **边界说明**：M4 文件夹建课（AC-CRT-04）不在本包；本修复不改变 `exported/`。

### 观察项（不阻塞，均非 M2 新代码引入或属官方既有行为）

- **O-1（P3，UI 死分支，上游 exported，复验仍存在）**：失败课时状态卡的 `Try again` 按钮不可达。`exported/app/components/workspace/NodeView.vue:1275-1291` 中 `canWriteYourself`（`author && (stub||failed)`，L373-375）的 `v-if` 先于 `v-else-if="node.status === 'failed' && author"`，失败时渲染的是 `Write it yourself`；重试仍可通过状态卡下方 "How should it be written? Optional" 输入框回车触发 `player.expand()`（E2E 即以此路径验证 AC-CRT-11）。建议 @palette 改为并列条件或调换顺序（PR #24 未改 `exported/`，本条未修复，不阻塞）。
- **O-2（P3，AC-CRT-03 保留）**：上传格式口径不完全一致：文件选择器列出 `.html/.htm`（`companion/create.ts:156-163`），但服务端 `sniff()`（`overlay/shell/src/api/files.ts:36-39`）因防脚本注入拒绝 HTML，返回 422「We cannot attach that kind of file. PDFs, images, audio, video, Office documents, text and zip files are fine.」；XLSX/CSV 可上传但不可读（`read:false`）；图片/音频/视频同样 `read:false`（文本模型不读），仅图片提案报 422「We couldn't read anything in what you attached…」——均显式失败、无静默丢内容，但未像 `proof/routes.ts:20` 的 `NO_PHOTOS` 那样给出"需视觉模型/改用其他格式"的替代建议。建议 @wire/@palette 统一文案与选择器。
- **O-3**：课程库 "Find a course" 输入框仅在课程总数 >6 时渲染（`pages/app/courses/index.vue:256`，官方 exported 行为）；E2E 以 7 门课验证搜索/空态。
- **O-4**：课程页多标签会随导航累积（课时标签持久保留在 DOM 的不同 pane），属官方多标签行为，不影响持久化与断言。
- **O-5**：`expandSchema` 单课时最多 12 块（`packages/engine/src/prompts/expand.ts:196`），19 类块覆盖必须跨课时验证；本条为口径说明。
- **O-6**：今日 Ask Bili 与聊天失败重试走 provider 500 → 错误文案 + `Try again`，重试复用同一条用户消息成功；验证经 fake provider。
- **O-7（既有测试时序 flake，非本 PR）**：首轮一次全量 `pnpm test` 中现有 companion 用例「sends the open draft to the model and revises it in place」（`apps/companion/test/lessons.test.ts:150`）报 `Test timed out in 15000ms`，单独复跑与其余全量运行均通过（本轮复验 `pnpm test` 全绿，companion 199/199）。推断为 Windows 高负载下既有 15s 超时余量不足（本 PR 未触碰 companion 实现）；建议 @merge 关注该用例超时余量。

## 4. unknown 清单

| # | 项 | 关联 | 原因 | 获取方式 |
|---|---|---|---|---|
| U-1 | 真实 Operator provider（DeepSeek/OpenRouter 真实 key）下的起草/生成/改写输出质量与计费 | AC-AI-04/05/06 质量面（本包按 issue 口径以 fake provider 验证链路，判定不含输出质量） | 环境无 Operator key；不产生费用 | Operator 在 Settings → AI key 录入真实 key → 走一遍建课→生成→改写，核对 Spending 账本与实际输出 |
| U-2 | 文件夹/多资料建课（AC-CRT-04，M4）下的 chunks/引用与 `allows_code` 行为 | AC-CRT-04（M4，不在本包）；D-1/D-2 修复未覆盖文件夹路径的回归 | 属 M4 范围 | 在 M4 验收时按 `AC-CRT-04` 复验（`chunksForCourse` 对 `course.folder` 仍走 `chunksForLesson`；`folder.ts` 的 `allows_code` 取自 build） |

## 5. 证据索引

- **浏览器 E2E（本 PR 落盘）**：`apps/web/test/e2e-m2a.mjs`（44 项检查；`node apps/web/test/e2e-m2a.mjs`）。覆盖：课程库卡片/列表/搜索/分组/归档/恢复/删除确认与取消、聊天起草→编辑→确认创建、课程首页与路径、课时生成（进行态/12 块渲染/完成态/失败重试 10 块含 code）、单块改写（三块不变+刷新保留）、History 预览与恢复、失败原因与重试、生成中断刷新恢复、手机 390 与平板 768 多端一致、Today 任务新建/完成/延期/到期、Today Ask Bili 与 provider 失败重试、0 外部请求。
- **API 级回归（本 PR 落盘）**：`apps/web/test/m2a-acceptance.test.ts`（20 用例全部通过）。覆盖：草案确认与幂等、修订、步伐参数、**19 类块（19/19）**、D-1 guard、语音类块剔除、单块改写与历史恢复、手改乐观锁、重新生成保留历史答题、失败原因与重试、host 中断恢复、课程 CRUD/分组/归档/删除、进度与学习时间跨重登/重启、5 类文件解析与不可读类型拒绝、**D-2 guard（pdf 资料→grounding chunks→引用保留，含改写）**、贴文/考试时间表 PDF 的待确认提取、附件与标注跨重启下载、Today 任务与截止同步。
- **截图**：`docs/qa/m2a-evidence/`（29 张，`e2e-m2a` 运行时重新生成；编号：01 课程库卡片、02 列表视图、03 草案卡片、04 编辑草案、05 创建成功、06 分组、07 课程首页、08 课时存根、09/09b 生成课时块（上/下）、10 完成态、10b 课程路径完成态、11 单块改写后、12 History 预览、13 失败状态卡、14 重试成功（10 parts）、**14b 代码块渲染**、15 中断刷新恢复、16/16b 手机、17 平板、18 归档区、19 删除确认、20 删除后、21 Today 任务、22 Today 刷新后、23 Ask Bili 回答、24 聊天 provider 错误、25 重试成功）。
- **既有测试基线**：`pnpm typecheck` ✓；`pnpm test` 全绿（core 55、player 73、engine 207/3 skipped、cli 12、companion 199、web 51）；`node apps/web/test/e2e-m1.mjs` 29/29。

## 6. 合并状态与后续

1. **未入 main / 无 CI 证据**：PR #24（D-1/D-2 修复，`agent/valve/dev-45-m2a-fixes`，head `8cc601d`）与 PR #16（本报告 + 测试 + 证据，`agent/filter/dev-45-m2a-acceptance`）均为 open；PR #16 分支已合入 main `b03d324` 与 PR #24（`5053d63`），因此 #16 当前 diff 含 #24 修复提交。GitHub Actions 仓库级停用 → 新 head 无 CI；本报告全部为本地复验证据。
2. **合并顺序建议（Operator 决定，agent 不合）**：先合 PR #24，再合 PR #16（或合 #16 时其已含 #24，合并后 #16 仅余测试、证据与本报告）。PR #16 含 2 处合并提交（main / PR #24）；如要求线性历史由 @merge 在合并前处理（非 force，需 Operator 授权）。
3. **E2E 进 CI**：`ci.yml` 未改（超出 @filter 范围；且当前 Actions 停用）；待 Actions 恢复后由 @merge 决定是否在 web smoke job 增加 `node apps/web/test/e2e-m2a.mjs`。
4. **复验后仍开放**：O-1（失败态 `Try again` 死分支，上游 exported）、O-2（上传格式文案一致性）为后续小修/issue 候选；U-1 待 Operator 真实 key；M4 文件夹建课按 M4 切片验收。
