# M3 验收报告 B — 练习/复习与计划/任务/日历（DEV-54）

- **日期**：2026-12-24
- **验收人**：@filter（独立验收，未参与实现）
- **验收范围**：`docs/product/bilimind-self-hosted-web-acceptance-criteria.md` 中 M3 标签的 24 条 AC：`AC-PRC-01..12`、`AC-PLN-01..09`（`AC-PLN-09` 为 P1，单列）、`AC-HOME-03`、`AC-HOME-04`、`AC-AI-08`。不含 DEV-53（笔记/白板）范围。
- **验收对象**：main `2dc00cd`（已含 M2）+ 本 PR 分支 `agent/filter/dev-54-m3b-acceptance`（仅测试、证据与报告，**不改产品代码**）。
- **状态声明**：本报告与测试在新分支提交；全部结论基于本机运行（真实 web host + 真实 Chromium + 本地 fake provider）；**无 CI 证据**（未查询 GitHub Actions），合并由 Operator 决定。

| 项 | 值 |
|---|---|
| main SHA（基线） | `2dc00cd`（`test(qa): add M2 chat acceptance report and browser e2e (DEV-46) (#15)`） |
| 验证分支 | `agent/filter/dev-54-m3b-acceptance`（本 PR） |
| 构建对象 | `apps/web/dist/main.cjs`（1.1.0，4786 KB）+ `pnpm --filter @bilimind/web spa` 生成的 SPA（`apiBase=/api`） |
| API 级回归 | `apps/web/test/m3b-acceptance.test.ts`：**13 passed · 5 expected fail（缺陷守卫 `it.fails`）** |
| 浏览器 E2E | `apps/web/test/e2e-m3b.mjs`：**全部断言 PASS · 18 XFAIL（已知缺陷守卫，见 §3）**；输出 `docs/qa/m3-b-evidence/e2e-m3b-run.txt`；截图 44 张（`docs/qa/m3-b-evidence/01…41`） |
| 环境 | Windows 11 Pro for Workstations 10.0.26200 · Node v24.22.2 · pnpm 10.18.1 · Chrome（playwright-core 1.64.1，headless，`channel: chrome`）· 本地 OpenAI 兼容 fake provider（`apps/companion/test/fake-provider.ts`，零花费、零外网）· Docker daemon 不可用 · 无 Operator 真实 provider key |
| 外网核对 | host 进程仅访问 `127.0.0.1`（fake provider）；浏览器仅访问实例源，**0 次** `bilimind.com` 或第三方请求（E2E 跨切断言） |

## 结论

**本包 M3 门槛：未达成。** 24 条 AC：**通过 10 · 部分 9 · 失败 5 · unknown 0**。阻断项集中在 5 个缺陷（§3）：

- **D-12（P1）** 课内 JavaScript 代码题在浏览器沙箱中无法运行：每次 Run 报 `QuickJSUseAfterFree: Lifetime not alive`、`0/1 passing`，代码题永远判错（`AC-PRC-09` 失败，`AC-PRC-01/05/PRC-04/AI-08` 受连带影响）。
- **D-1（P1）** 课内任意题型提交后**当场不显示结果**：表单复位、通过数仍为 `0/N`，刷新后才显示已保存的得分/反馈（`AC-PRC-04` 失败，`PRC-05` 部分）。
- **D-11（P1）** 应用内链接进入 `/app/check` 会并发触发两次 `startCheck`：生成**两批共 8 道**检查题、2 次模型调用，多出 1 个孤儿批次；页面可能在作答中途被重置回介绍页，或刷新后恢复到另一批次（`AC-PRC-03` 失败，`PRC-11` 部分）。
- **D-4（P1）** web host 的 `plan-tasks` 行规则丢弃 `priority`、`started_at`、`checklist`、`starts_at`：优先级/清单不持久，拖到 Doing 立即弹回并回退（`AC-PLN-04` 失败）。
- **另有**：`AC-PLN-09`（P1）无提醒/通知设置与通道（D-8）；`AC-PLN-01` 受 D-10（移除样例后当天计划冻结为空）影响、`AC-PLN-06` 受 D-3/D-13 影响、`AC-PLN-02/05/07`、`AC-PRC-12`、`AC-AI-08` 各有一项部分缺口（详见 §2/§3）。

工作正常且证据充分的部分：全部 10 种官方题型渲染/作答/提交与判分（客观题程序判定、主观题 rubric 判分+逐条标准+引用原文的反馈、自评不造分、AI 不可用明确说明且不造分）；检查（check）从课程/课时/主题/截止日期入口进入、模型出题、作答/置信度、刷新续答、离线重试、答案/解析/可点击引用来源、"按错题继续问"；闪卡 FSRS 间隔预览、到期与复习统计、Due/Practice 一致、复习日志幂等与旧记录不覆盖新记录；准备程度仅由冷检查计算、薄弱主题回到计划、准备程度与真实成绩对比；成绩录入/权重/所需分数/同步 Today 与准备程度；Today 各入口跳转与新增/完成/延后一致；日历周/月/列表视图与条目跳转；逾期提示与修复；三端视口无横向滚动；0 `bilimind.com` 出站。

## 1. 验证环境与命令（可复现）

```sh
pnpm install --frozen-lockfile
pnpm --filter @bilimind/web spa            # Nuxt 静态构建 -> apps/companion/spa
pnpm --filter @bilimind/web build          # dist/main.cjs
pnpm --filter @bilimind/web typecheck      # 通过
pnpm --filter @bilimind/web test           # 5 files, 64 passed + 5 expected fail（本 PR 新增 m3b-acceptance.test.ts）
pnpm test                                  # 全仓 exit 0：core 55 · player 73 · engine 209(+3 skipped) · cli 12 · companion 214 · web 64(+5 expected fail)
node apps/web/test/e2e-m3b.mjs             # 浏览器 E2E：全部 PASS + 18 XFAIL；截图写入 docs/qa/m3-b-evidence/
```

- **E2E 架构**：`e2e-m3b.mjs` 启动真实 `apps/web/dist/main.cjs`（`--require` redirect shim 把 `api.deepseek.com` / `openrouter.ai` 重定向到本地 fake provider 并记录 host 访问），真实 Chromium 驱动桌面 1440×900、平板 768×1024、手机 390×844 三视口；截图 44 张、运行日志 `docs/qa/m3-b-evidence/e2e-m3b-run.txt`。
- **XFAIL 约定**：断言"期望行为"的缺陷守卫在缺陷存在时打印 `XFAIL`（不计失败），缺陷修复后会变为 `XPASS` 并使脚本失败，提示移除守卫并转正为 `PASS`。API 侧对应 `it.fails`。
- **数据种子**：全部通过真实 API 播种（课程提案、4 个主题 + 词汇主题、生成的课时、截止日期、过去 2 天的课程场次与今天的一场课、2 张到期卡片）；AI 回复（出题/判分/追问/rubric）全部来自 fake provider，零花费、零外网。
- **断言脚本**：`m3b-acceptance.test.ts` 走真实 `createWebHost -> createApi -> SQLite`，覆盖题型/判分/历史、check 范围/续答/引用/失败重试、闪卡复习日志与到期计数、readiness 与成绩对比、计划/槽位/时区边界、任务与截止日期 CRUD、以及 5 个缺陷守卫。

## 2. 24 条 AC 判定矩阵

证据约定：`e2e` = `apps/web/test/e2e-m3b.mjs`（括号内为断言摘录）；`api` = `apps/web/test/m3b-acceptance.test.ts`（用例名）；截图位于 `docs/qa/m3-b-evidence/`。判定：通过 / 部分 / 失败。

| AC | 优先级 | 判定 | 证据 | 备注 |
|---|---|---|---|---|
| AC-PRC-01 | P0 | 通过 | `e2e`（lesson renders every official assessment kind：Multiple choice / Select all that apply / Fill the blanks / Numeric answer / Put in order / Short answer / Essay / Marked by AI / You mark it / Project / Code；十种均 `POST /assessments/:id/attempt` 201）；`api`「a generated lesson exposes every assessment kind …」 | 截图 01、03b、04。提交均真实落库并在刷新后回显；**当面不显示结果见 D-1**；代码题永远判错见 D-12 |
| AC-PRC-02 | P0 | 通过 | `e2e`（Practice `Check now` → `/app/check?subject=…&from=…`；Deadlines 页 `Check 2 topics` → `/app/check?deadline=<quizId>`；课时 `Explain it back` → `/app/check?purpose=teach&topics=<topicId>&from=…`）；`api`「starts checks per scope …」（deadline/subject/topic 范围、题数） | Today 计划的 check 行与考试（exam）截止日期走同一 `deadline`/`hrefless` 入口（代码走查 `today-layout.ts:73`、`Deadlines.vue:148`、`Next.vue:112`）。截图 05、09 |
| AC-PRC-03 | P0 | **失败** | `e2e` XFAIL D-11（从课时点 `Explain it back` → `POST /checks=2`、`check_write=2`，`explain rows=2`）；单次完整加载路径 `api`「starts checks per scope …」通过 | 模型出题/保存/续答在单批次下正常；**应用内入口并发双启动**（D-11）造成双批次、双倍 AI 调用、孤儿题目，且刷新后可能恢复到未作答的另一批（观测：`2 of 4 → 介绍页`） |
| AC-PRC-04 | P0 | **失败** | `e2e` XFAIL D-1（提交后表单复位、`0/10 passed`，刷新后才显示 `Passed/Not yet` 与 `2 attempts`）；`api`「… recognizes every attempt and its history …」（提交/重答/历史/最佳分/重读） | 数据层完整（每步真实保存、刷新恢复）；**当场不回显结果**（D-1）使"提交→看到已保存结果"的用户流程失败。截图 02、04 |
| AC-PRC-05 | P0 | 部分 | `e2e`（rubric 短答 `80 / 100` + 引用原文反馈 + `Motion verbs`/`Agreement` 逐条；essay/project 同；自评 `Marked complete by you` 且无分数；check 试卷 Right/Not quite；AI 不可用保留答案、`Couldn't mark this one`+Try again、重试只判一次）；`api`「subjective kinds are rubric-marked …」「a lesson whose rubric grader has no key never makes up a score」 | 客观题程序判定（mcq/multi/cloze/numeric/ordering）、主观题 rubric、AI 不可用明示且 `score=null` 全部通过；**D-1** 使课内题反馈需刷新才见，**D-12** 使代码题恒判错。截图 03b、11、14、15 |
| AC-PRC-06 | P0 | 通过 | `e2e`（试卷显示 `You wrote:` / `The answer:` / 反馈；来源 chip 标题 `Lesson · Passato prossimo: “Essere pairs with verbs of motion.”`；点击来源 → 打开对应课时）；`api`（`source.node_id`/`label`/`quote` 校验） | 截图 11；`api` 校验 `quoteIn` 精确引用 |
| AC-PRC-07 | P0 | 通过 | `e2e`（评分按钮预览 `Again in 1 min · Hard in 6 min · Good in 10 min · Easy in 8 d`；Easy 后 `2 answers … 2 remembered`；服务端保存 `fsrs`/`due_at`/`last_review_at`；Due 2→0 且练习页计数一致；空闲后 Practice 显示 `Nothing to review right now`）；`api`「records a review once, refuses an older review over a newer one …」 | 截图 06–08。掌握程度以 FSRS 状态/到期与话题 `% practised` 体现（无独立"掌握度"数值，非缺陷） |
| AC-PRC-08 | P0 | 通过 | `api`「readiness is computed from cold checks only …」（0→50%、topic checked/missed、错误主题回计划 `Go back over Ordering food`）；`e2e`（截止日期页 `Readiness said 50%. You got 74%.` + `You did better than your checks showed.`；主题状态 `Checked · N of N right` / `Missed in …`；Today 卡片 `… so far you have 74% on the 30% that's been marked…`）；`api` 含 `readiness_said` 写入 | 截图 16、19、20 |
| AC-PRC-09 | P0 | **失败** | `e2e` XFAIL D-12（Run 1 check → 沙箱报 `QuickJSUseAfterFree: Lifetime not alive`、`0/1 passing`；提交后 `Not yet 0 of 1 tests passed`）；`api`「a Python code block from the model is dropped by the generator」 | JS 代码题可写码/提交/保存历史，但**不能运行通过**（D-12，P1）。非 JS 代码题（Python/SQL/HTML）在生成规范化阶段被丢弃（D-9，`packages/engine/src/normalise/blocks.ts:108-109`），因此"首次 CDN 下载需明确提示/同意"分支在当前构建无任何可达 UI 路径（unknown，见 §6）；代码走查显示 `CodeAssessment.vue` 在编辑器聚焦即 `warmOnIntent`，`RuntimeState.vue` 仅提示"Preparing…/Downloads about 10 MB"而非同意门。截图 03、04 |
| AC-PRC-10 | P0 | 通过 | `e2e`（`/app/check` 上助手 dock、`Ask Bili` 输入框与开关均不存在 `{dock:false,askBox:false,askLink:false}`）；`api`（check wire 不含 `expected`/`rubric`/`material`，`revealed` 仅在判分后出现） | 检查路由整程隐藏；离开（Done / 按错题继续问 → 聊天）即恢复。截图 09、12 |
| AC-PRC-11 | P0 | 部分 | `e2e`（完整加载的单批次：答 1 题 → 刷新 → `2 of 4` 从下一题续答；离线提交保留答案并显示 `Couldn't mark this one` + `Try again`，恢复后重试只判一次）；`api`（重复 answer 幂等、check 失败保留答案、复习日志幂等/旧记录不覆盖）；XFAIL D-11 | 单次加载/离线/失败重试均通过；**应用内入口的重复启动**（D-11）产生双批次，导致"刷新可恢复"在正常链接流程下可能落到介绍页/另一批次（本次运行实际观测到 `2 of 4 → 介绍页`） |
| AC-PRC-12 | P0 | 部分 | `e2e`（录入权重 30% + 分数 74 → `74% so far`、`From 1 mark, 30% of the grade. 70% still to come: Final.`；目标 70% 时 `you need about 69% on what's left`；`The score you need` 76%（B+）/90%（A）随选项变化；Today 成绩卡同步；刷新保留；`readiness_said` 对比）；XFAIL D-5（目标分输入 85 刷新后回空） | 权重/分数/所需分数/同步/持久化通过；**自定义目标分（aim）不保存**（D-5，`subjects.grade_target` 不在行规则内）。截图 16–19 |
| AC-PLN-01 | P0 | 部分 | `e2e`（Today 计划来自真实数据（check/lesson/prepare/review）；`Add a task` 出现；`Mark done` 刷新仍在；`Move to tomorrow` 移出今日计划且刷新不回；逾期任务 nudge `1 task is behind` + `Move one` 修复）；`api`「builds the day from real rows …」；XFAIL D-10 | 计划读取/完成/延后/重建均通过；**移除样例后当天计划被冻结为空**（D-10：`ensure()` 把已墓碑化的 starter 行当作"当天已计划"），直到显式重建（`Plan my week` / 完成检查）才恢复。截图 21、22、22b |
| AC-PLN-02 | P0 | 部分 | `api`「study slots and the goal drive the week plan …」（显式学习时段决定今日课程任务与其时间；移动时段/提前结束日期后重建生效）；`e2e`（日历周/月切换；`pace` 卡出现于课程 Path 列表：`Add Sundays` → 新 slot 保存、计划重绘；`Move to 6 February` 422）；XFAIL D-13 | 周/月计划视图与"可用时间（学习时段）"调整保存通过；**"Move to …"（调整目标完成日）被 422 拒绝**（D-13）；且调整可用时间/目标的唯一 UI 入口是"落后"时的 pace 卡，无通用目标/时段编辑器。截图 22c、28、29 |
| AC-PLN-03 | P0 | 通过 | `e2e`（周视图含 `Grammar lab`/`Quiz 1`/计划块；前一/后一周切换与 Today 回位；月视图含 `Quiz 1` 与班级/学习计数，点日进入该周；`All deadlines` 列表；点条目 → peek → `Open` → `/app/d/:id`）；`api`（session/deadline/plan 数据源） | 截图 28–31。说明：列表（All deadlines）只列截止日期；任务/复习/课程在周/月视图呈现 |
| AC-PLN-04 | P0 | **失败** | `e2e`（看板三列 + 卡片；新建任务（标题/优先级 High/今日）；任务页备注持久；搜索过滤与空态；删除等待 Undo 6s 后服务端移除；列表视图）；XFAIL D-4 ×4（清单步骤立即消失；优先级/步骤刷新后丢失；`Move to Doing` 卡片立即弹回且刷新后仍在 To do）；`api` D-4 guard | CRUD/完成/延期/删除/列表/搜索通过；**官方字段（优先级、清单/子项、Doing 状态、时间）不持久**（D-4：`RULES['plan-tasks']` 缺 `priority`、`started_at`、`checklist`、`starts_at`）。截图 23–27 |
| AC-PLN-05 | P0 | 部分 | `api`（截止日期 create/edit/delete：标题/类型/时间/权重；`Changed by you.` 溯源；删除 404）；`e2e`（课程 Deadlines 视图含权重/日期/standing；Today/Week/Calendar/课程页显示一致；Deadline 页无任何修改/删除控件 XFAIL D-6） | 数据层 CRUD 与跨页一致通过；**UI 无修改/删除截止日期或考试信息的入口**（D-6），创建仅能经课程草稿 / 对话动作 / 粘贴识别。截图 33、34 |
| AC-PLN-06 | P0 | 部分 | `api`（目标 + 学习时段 + 截止日期驱动计划与重建；`PATCH goals ends_on` 生效）；`e2e`（`Plan my week` 可触发并提示 `Your week is planned`；`Move to tomorrow` 保留；pace 卡调整时段重绘计划）；XFAIL D-3（移动后的块在旧日被重新规划，产生双份）；XFAIL D-13（pace 卡移动完成日 422） | 生成与部分调整通过；**`Plan my week` 把手工移动的块重新排回原日期**（D-3，与 toast"移动过的内容留在原处"矛盾），且"移动完成日"失败（D-13）。截图 32 |
| AC-PLN-07 | P0 | 部分 | `api`「the goal time zone decides which day …」（同一卡在 Kiritimati 不计入"今天"、Pago Pago 计入；非法时区 422；周重复学习时段按星期出现在正确日期）；`e2e`（Settings 时区只读、无日期格式设置，XFAIL D-7 ×2） | 服务端时区口径与每周重复时段通过；**UI 无法修改时区、无日期格式设置**（D-7）。截图 35 |
| AC-PLN-08 | P0 | 通过 | `e2e`（今日计划/本周（Week 卡）/即将到期（`Coming up`）/已逾期：昨日未完成任务 `1 task is behind` + `Move one` 修复并进入今日计划；逾期截止日期在看板带 rose 逾期标记；`Late essay` 在截止日期视图 `Behind you`）；`api`（逾期截止日期 `due_at` 过去、DUE_SOON 排除） | 截图 22b、23 等。"四态"分别由 Today 计划、Week 卡、Due（今日/即将到期）与逾期样式/nudge 区分 |
| AC-PLN-09 | P1 | **失败** | `e2e` XFAIL D-8（Settings 仅 3 个开关：Quiet AI / Make me try first / Share results；无提醒/通知开关，也无通道说明）；代码走查：`GET /notifications` 恒返回 `[]`，无浏览器/站内通知实现 | P1 单列；未实现提醒/通知设置与任何触发通道。截图 35 |
| AC-HOME-03 | P0 | 通过 | `e2e`（完成课时 + 完成检查 + 复习卡片后回 Today：Hero 指向下一课时/待办（`Pick up where you left off`）、Week 含课程班级与计划块、`How your grades stand` 74% 与所需分数、`Coming up` 含 Final 与准备度 20%）；`api`（readiness/成绩数据真实写入） | 截图 19、21。说明：Today 的官方组件集不含独立"最近学习记录/统计"卡片，最近学习体现为 Hero/Plan/Week 的真实值。**D-10** 影响移除样例后的新账号当天计划（见 `AC-PLN-01`） |
| AC-HOME-04 | P0 | 通过 | `e2e`（`Coming up` → `/app/d/<finalId>`；Week 卡班级块 → `/app/courses/<id>?open=class:<id>`；Week 标题 `plan` → `/app/calendar`；Hero/计划行 → 对应课时/任务；新增、完成、延后任务后 Today 刷新一致） | 截图 21、22。说明：自建任务行按导出官方设计不跳转（`taskHref` 对 `own` 返回 null，无 chevron），其编辑经 `…` 菜单与 Tasks 看板（观察 O-3） |
| AC-AI-08 | P0 | 部分 | `e2e`/`api` 见 `AC-PRC-05`：选择/多选/填空/数字/排序由程序判定；简答/论述/项目由模型按 rubric 判分并给分项、分数、通过状态与引用原文的反馈；重提交重新判分（API 两次 rubric 调用、两条 attempt）；teach-back 追问一问一答后判分；`Ask about what I missed` 把错题与作答带入新对话；判分失败（无 key / provider 500 / 断网）明确说明且不造分 | 语音/口语题判分按 AC 归属 M5（AC-CRT-13），不在本包。**D-1/D-12** 影响课内即时回显与代码题。截图 03b、11、12–15 |

**计数**：通过 10 · 部分 9 · 失败 5 · unknown 0（共 24 条；其中 P1 1 条 `AC-PLN-09` 失败）。

## 3. 缺陷清单（不修根因；owner 为推断，供 @trigger 路由）

每条均在测试里留了守卫（`e2e-m3b.mjs` 的 XFAIL / `m3b-acceptance.test.ts` 的 `it.fails`），修复后守卫会转红提示转正。

### D-1（P1，owner 推断：@palette）— 课内题型提交后当场不回显结果，表单复位，刷新才显示

- **复现（确定性）**：任一含 `quiz`/`project`/`code` 题型的课时 → 作答任一题（如单选选 `essere`）→ `Submit`。服务端 `POST /assessments/:id/attempt` 返回 201（得分 100/Passed 已保存），但**界面立即回到未作答表单**，题块计数仍为 `0/N passed`；整页刷新后显示 `Passed`、`1 attempt`、反馈/得分。E2E `02-lesson-after-submit-reverted.png` 与 `04-lesson-results-after-reload.png`。
- **期望 / 实际**：期望提交后当场显示得分、反馈与"Try a different answer"；实际必须刷新。全部 10 种题型均受影响（E2E 逐个提交均复现）。
- **疑似根因（inferred，已用 10 行 Vue 复现脚本验证）**：`useNodePlayer.ts` `onGraded()` 先写 `attempts.value`，随后 `node.value = { ...node.value, progress }` 触发 `assessments` computed 身份变化（`fetched` 为浅层、`local` 为深 reactive）→ `watch(assessments, () => loadAttempts())` 用**过时的内嵌 attempts（空）**重建 `attempts.value`，覆盖刚写入的 attempt。
- **证据**：`docs/qa/m3-b-evidence/02-lesson-after-submit-reverted.png`、`04-lesson-results-after-reload.png`；E2E XFAIL 行；API 层不受影响（`m3b-acceptance.test.ts` 通过）。

### D-2（P2，owner 推断：@palette）— 截止日期来源处显示原始 i18n key `today.confidence.own`

- **复现**：打开任一含"Added by you."来源的截止日期页（如 Final）→ 来源列表出现 `today.confidence.own` 原文。
- **期望 / 实际**：应显示"Set by you"之类的本地化文案；实际显示 key。`Confidence.vue:20` 取 `today.confidence.${value}`，而 7 个 locale 的 `today.json` 的 `confidence` 仅定义 `official`（缺 `own`/`heard`/`shared`）。
- **证据**：`docs/qa/m3-b-evidence/20-deadline-readiness-vs-grade.png`、`33-deadline-page.png`；E2E XFAIL D-2。

### D-3（P1，owner 推断：@valve）— `Plan my week` 把手工移动过的计划块在原日期重新排一份（双份）

- **复现**：把今日计划中任一非 own、未完成的任务改到明天（`Move to tomorrow` 或 `PATCH /companion/plan-tasks/:id {date}`）→ 日历点 `Plan my week`（或 `POST /companion/plan/rebuild?date=<today>`）→ 今日计划重新出现同名任务，同时明天仍保留移动后的那份。
- **期望 / 实际**：期望"移动过的块留在新日期，不在旧日重排"（UI toast 原文承诺 `Anything you moved stays where you put it.`）；实际出现两份。`week-plan.ts` 注释称服务端以 `moved_from` 钉住已移动任务，但 `planner.ts:rebuild()` 未实现该逻辑，且 `RULES['plan-tasks']` 也不接收 `moved_from`。
- **证据**：`docs/qa/m3-b-evidence/32-calendar-plan-my-week.png`；E2E XFAIL（`title="Go back over Ordering food" re-planned=1 tomorrow=1`）；`m3b-acceptance.test.ts` `it.fails` D-3。

### D-4（P1，owner 推断：@valve）— web host 行规则丢弃任务字段：优先级 / 清单 / Doing 状态 / 时间点均不持久

- **复现**：① 任务页添加一个步骤 → 步骤立即消失；② 新建任务选优先级 High → 详情显示 High，刷新后丢失；③ 看板 `Move to Doing`（或拖拽）→ 卡片弹回 To do，刷新仍在 To do；④ 新建任务选时间（`starts_at`）→ 被丢弃。API 层：`POST /companion/plan-tasks {priority:3, started_at, starts_at:'14:00', checklist:[…]}` 返回行中这些键全部缺失（`status=201` 但被静默裁剪）。
- **期望 / 实际**：官方字段可设置并持久化；实际被 `overlay/shell/src/api/rules.ts` 的 `RULES['plan-tasks']` 静默丢弃（只声明了 `date, subject_id, deadline_id, topic_id, item_id, kind, title, detail, minutes, position, done_at`）。`RULES.deadlines` 同样缺 Tasks 页写入的 `priority/notes/checklist/started_at`。
- **证据**：`docs/qa/m3-b-evidence/25-task-page.png`、`26-task-page-after-reload.png`、`27-task-doing-after-reload.png`；E2E XFAIL ×4；`m3b-acceptance.test.ts` `it.fails` D-4。

### D-5（P1，owner 推断：@valve / @palette）— 目标分（aim）写入被静默丢弃，刷新回空

- **复现**：课程 Grades 页在 `The overall mark you're aiming for, %` 输入 `85` 回车 → 刷新 → 输入框为空；`neededOnRest` 仍按默认 70% 计算；Today 成绩卡同样按 70%。API：`PATCH /companion/subjects/:id {grade_target:85}` 返回 200 但返回行无 `grade_target`（`RULES.subjects` 未声明该字段）。
- **期望 / 实际**：目标分保存并驱动"所需剩余分数"；实际静默丢失且无错误提示。
- **证据**：`docs/qa/m3-b-evidence/18-grades-aim-after-reload.png`；E2E XFAIL D-5；`m3b-acceptance.test.ts` `it.fails` D-5。

### D-6（P2，owner 推断：@palette）— 截止日期/考试信息在 UI 中没有修改与删除入口

- **复现**：打开任一截止日期页（`/app/d/:id`）与课程 Deadlines 视图 → 全部按钮仅 `Practise …`、`Pass/B/B+/A`、`Add a link` 等，无 edit/delete/rename；全站搜索无修改截止日期日期/时间/类型/所属课程的界面。API 的 `PATCH/DELETE /companion/deadlines/:id` 正常（`m3b-acceptance.test.ts` 通过）。
- **期望 / 实际**：应能新建、修改（日期、时间、所属课程、类型等）、删除；实际只能经课程草稿、对话动作或粘贴识别创建，无法在界面修改/删除。
- **证据**：`docs/qa/m3-b-evidence/33-deadline-page.png`、`34-course-deadlines.png`；E2E XFAIL D-6。

### D-7（P2，owner 推断：@palette）— 设置中时区只读，且没有日期格式设置

- **复现**：`/app/settings?section=preferences` → `Times are shown in Asia/Shanghai` 为纯文本，无可操作控件；全页无日期格式选项。
- **期望 / 实际**：可修改时区与日期格式并即时换算显示；实际只读展示（时区实际取自 active goal；服务端口径正确，`m3b-acceptance.test.ts` 时区边界用例通过）。
- **证据**：`docs/qa/m3-b-evidence/35-settings-preferences.png`；E2E XFAIL D-7 ×2。

### D-8（P1，对应 `AC-PLN-09`；owner 推断：@palette / @valve）— 无提醒/通知设置与任何通知通道

- **复现**：Settings 偏好页仅 3 个开关（Quiet AI / Make me try first / Share results）+ 语言 + 主题 + 只读时区；无 reminder/notification 项；`GET /api/notifications` 恒返回 `[]`；代码中无浏览器通知或站内通知投递实现。
- **期望 / 实际**：按 AC 应有提醒/通知开关、保存生效、按官方通道（浏览器/站内）触发，通道不可用时明确说明；实际整体缺失。
- **证据**：`docs/qa/m3-b-evidence/35-settings-preferences.png`；E2E XFAIL D-8。

### D-9（P2，owner 推断：@palette / @void）— 代码题仅支持 JavaScript；Python/SQL/HTML 运行时路径与"首次下载同意"分支不可达

- **复现**：让模型返回 `language:"python"` 的 `code` 块 → 生成后该块被丢弃（`m3b-acceptance.test.ts`「a Python code block from the model is dropped…」：`blocks=explainer,diagram,analogy,assessments=0`）。`packages/engine/src/normalise/blocks.ts:108-109` 明确丢弃非 JS 代码块（注释标 P2 / HACKATHON）。
- **期望 / 实际**：AC-PRC-09 要求"首次沙箱运行时下载需有明确提示/同意；失败给原因"。现状：生成管线只产出 JS（运行时随包内置，无 CDN）；Python/SQL/HTML 的 `RuntimeState` 仅停留在导出的 UI 代码中，无用户路径可达；且代码走查显示 `CodeAssessment.vue:80-84` 在编辑器聚焦即 `warmOnIntent`（先下载后 Run）、`RuntimeState.vue` 只有"Preparing… / Downloads about 10 MB"提示而非同意门。实际行为因不可达记为 unknown（§6）。
- **证据**：`m3b-acceptance.test.ts` 边界用例；`apps/companion/exported/app/components/assessments/CodeAssessment.vue:78-84`、`components/assessments/code/RuntimeState.vue:1-52`、`packages/engine/src/normalise/blocks.ts:103-127`。

### D-10（P1，owner 推断：@valve）— 移除样例后当天计划被冻结为空（`ensure()` 把墓碑行当作"已计划"）

- **复现（API 确定性）**：带 starter 的实例 → `DELETE /api/companion/samples`（会 bury 当日 sample plan rows）→ 创建课程 → `GET /api/companion/today?date=<today>` → `plan.tasks = []`（尽管存在课程/主题/卡片/截止日期）；再 `POST /api/companion/plan/rebuild?date=<today>` → 正常生成（如 `check / lesson / prepare / review`）。`planner.ts:344-347` 的 `ensure()` 以 `SELECT 1 FROM rows WHERE collection='plan-tasks' AND json_extract(body,'$.date')=?` 判断"已写过"，未过滤 `deleted=0`。
- **期望 / 实际**：Today 应据真实数据生成当日计划；实际在新用户最常见的"移除样例"路径上显示 `Nothing planned for today.` 直到显式重建（点 `Plan my week`、完成一次检查等）。
- **证据**：E2E XFAIL D-10（`tasks=0`）后显式重建得到 5 项；`m3b-acceptance.test.ts` `it.fails` D-10；`apps/companion/overlay/shell/src/api/planner.ts:343-347`。

### D-11（P1，owner 推断：@palette）— 应用内进入 `/app/check` 触发两次 `startCheck`：双批次（8 题）、双模型调用、孤儿批次、页面回退与续答错批

- **复现（确定性）**：从课程 Practice 点 `Check now`（或课时页点 `Explain it back`）→ 服务端收到 **2 次** `POST /api/companion/checks`，生成 **2 个 batch**（冷检查各 4 题，共 8 行；teach-back 各 1 题，共 2 行），fake provider 记录 **2 次** `check_write`。两批 `asked_at` 相同，`openSitting()` 取最近开放批次时可能命中未作答的另一批 → 页面在作答中途回到介绍页（E2E 实测点击置信按钮后出现 `2 of 4`，随后被重置回 `Start`），刷新后可能恢复到另一批并重新提问。
- **期望 / 实际**：一次进入只建立一个 sitting、一次模型调用、4 行；实际双份（浪费 AI 费用、孤儿题目、续答错乱）。完整整页加载只触发一次（`GET` 导航路径正常），故问题限于 SPA 内导航。疑似 `check.vue` 的 `onMounted(arrive)` 与 `watch(() => route.fullPath, arrive)` 各触发一次且 `arrive()` 无并发令牌。
- **证据**：E2E XFAIL D-11（`POST /checks=2 check_write=2`；`explain rows=2`）；运行日志与时间戳记录在 `docs/qa/m3-b-evidence/e2e-m3b-run.txt`。

### D-12（P1，owner 推断：@palette）— 课内 JavaScript 代码题在浏览器沙箱运行失败（`QuickJSUseAfterFree`），永远无法通过

- **复现（确定性）**：含 `code`（javascript/function）题的课时 → 点 `Run 1 check` → 输出 `Failed: QuickJSUseAfterFree: Lifetime not alive`、`0/1 passing`；点 `Submit results` → 判分 `Not yet`、`0 of 1 tests passed. Still failing: "adds"`；整课因此停在 `8/8 passed`（quiz）而无法达成"全部通过→课时自动完成"（XFAIL「all ten checks pass…」）。任何 JS 代码题都会触发（首次运行即失败，与是否预热无关）。
- **期望 / 实际**：期望 `1/1 passing`、提交后 `Passed`、课时自动完成；实际沙箱每次报生命周期错误。运行时加载阶段显示 `ready`（quickjs-emscripten 模块已载入），失败发生在执行/判分句柄使用处。
- **证据**：`docs/qa/m3-b-evidence/03-code-exercise-run.png`、`04-lesson-results-after-reload.png`；E2E XFAIL D-12 ×2。

### D-13（P2，owner 推断：@valve）— 以 `finish.kind:"none"` 创建的课程目标无法被整行 PATCH（pace 卡 `Move to …` 422）

- **复现（确定性）**：`POST /companion/courses`（proposal `finish.kind:"none"`）→ 目标行 `finish_kind:"none"`；在课程 Path 列表 pace 卡点 `Move to <date>` → 客户端 upsert 整行 `PATCH /companion/goals/:id` → **422**（`RULES.goals.finish_kind` 只接受 `exam|project|date|null`，`propose.ts:selfGoal` 却写入 `'none'`）；`ends_on` 不变。API 守卫同复现。
- **期望 / 实际**：移动完成日应保存并重绘计划；实际 422、无变化（`Add <weekday>` 新增学习时段正常，`slots 0→1`）。
- **证据**：`docs/qa/m3-b-evidence/22c-course-pace-card.png`；E2E XFAIL D-13（`ends_on 2027-01-23 -> 2027-01-23`；HTTP 日志 `422 PATCH /api/companion/goals/:id`）；`m3b-acceptance.test.ts` `it.fails` D-13。

## 4. 横切项核对

| 项 | 结果 | 证据 |
|---|---|---|
| 0 `bilimind.com` 出站 | 通过 | host 访问记录仅 `api.deepseek.com`（被 shim 重定向到 `127.0.0.1`）；浏览器请求仅实例源（0 第三方） |
| 三种题型之外的检查隔离（检查时无笔记/助手） | 通过 | `AC-PRC-10` E2E 断言；check wire 不含答案/评分标准 |
| 三端视口 | 通过 | 手机 390×844：Today / Calendar（单日+周条）/ Tasks（单列切换）/ Grades 均无横向滚动，Today 底部导航在屏；平板 768×1024：Today、Calendar 无横向滚动（截图 36–41） |
| 数据持久化（刷新/重登/host 重启） | 部分 | 刷新/重登覆盖于 E2E；`m3a`-style host 重启未在本包新写（沿用 M1/M2 结论）；受 D-4/D-5/D-10 影响的字段不持久（见 §3） |
| 真实 provider key | 未执行（unknown） | 无 Operator key；见 §6 |
| 代码沙箱 CDN 同意/失败提示 | 不可达（unknown） | 见 D-9 与 §6 |
| 页面错误 / 控制台 | 通过（1 条观察） | `errorsOnPage=0`；控制台 1 条 404 `GET /api/courses/1`（观察 O-1） |

## 5. 观察项（不单独阻塞，交 @trigger / @wire 判断）

- **O-1**：移除样例后首屏出现一条 `404 GET /api/courses/1`（已删除的样例课程被后台刷新一次），仅控制台噪声，无页面错误。
- **O-2**：在 Grades 页录入某场考试/测验分数会按 `tickedStatus` 把它标为 `done`/`submitted`，因此它从 Today `Coming up` 与 Tasks `To do` 消失（`Coming up` 仅剩 Final）；符合现有 tick 规则，但 AC-HOME-04 走查时需知晓。
- **O-3**：Today 计划里的**自建任务**行按导出官方设计不跳转（`taskHref` 对 `own` 返回 null，无 chevron），其操作在 `…` 菜单与 Tasks 看板；非自建行（课时/检查/复习/截止日期工作）均跳转对应对象。
- **O-4**：日历列表视图（`All deadlines`）仅列截止日期；任务与复习在周/月视图呈现。
- **O-5**：`today.confidence.*` 除 `official` 外 7 个 locale 全缺（`own`/`heard`/`shared` 任一都会露 key），不只 `own`。
- **O-6**：设置中"提醒"属性和 `GET /notifications` 均为空壳（与 D-8 同源）；M1 的 `/notifications` stub 无数据来源。
- **O-7**：Today/课程头部的"准备程度"（如 Final `20% ready`）按全部未检查主题计 0 参与加权，属预期口径；与 `readiness.ts` 一致。
- **O-8**：E2E 的 `openCheck` 从应用内链接进入会受 D-11 影响（双批次）。为验证其余 AC，冷检查流程使用整页加载（单批次）；D-11 在 teach-back 链接与冷检查链接入口均以 XFAIL 记录。

## 6. unknown 清单与获取方式

| 编号 | 项 | 原因 | 获取方式 |
|---|---|---|---|
| U-1 | 真实 Operator provider（DeepSeek / OpenRouter）下的出题与 rubric 判分质量、费用对账 | 环境无 Operator key | 在 Settings → AI key 添加 Operator 自己的 key 后重跑 `node apps/web/test/e2e-m3b.mjs`（host 环境变量去掉 redirect shim）；或人工走查 `m3b-acceptance.test.ts` 对应用例 |
| U-2 | Python/SQL/HTML 运行时首次下载的提示/同意与 CDN 失败提示 | 生成管线丢弃非 JS 代码块（D-9），无可达 UI 路径 | 先修复/放开 `normalise/blocks.ts` 的 JS-only 门，或用带非 JS `code` 块与 `assessment` 的 fixture 课程注入后走查 `CodeAssessment` → 确认是否引入显式同意门 |
| U-3 | 与 bilimind.com 官方托管 Web UI 的交接日一致性对照 | 无官方账号/未访问 | Operator 用官方账号对照其 Today / 练习 / 计划 / 任务 / 日历页面；本包以 `exported/` 官方导出的组件与文案为事实基准 |
| U-4 | 本 PR 的 CI 状态 | 未查询 GitHub Actions（本地已跑 typecheck / web test / E2E） | 打开 PR 页查看 checks |
| U-5 | 口语题判分与语音相关题 | 按 `AC-AI-08` 说明归 M5（AC-CRT-13） | M5 验收 |
| U-6 | Docker/HTTPS 部署形态下的上述流程 | 本机 Docker daemon 不可用；本包只跑 Node host | 按 `docs/self-hosting.md` 起 compose 后复跑 `e2e-m3b.mjs`（指向容器地址） |

## 7. 证据索引

- `docs/qa/m3-b-evidence/e2e-m3b-run.txt`：E2E 全量断言输出（含 18 条 XFAIL 守卫原文）。
- 截图（`docs/qa/m3-b-evidence/`，共 44 张）：
  - 题型与判分：`01-lesson-all-kinds.png`、`02-lesson-after-submit-reverted.png`、`03-code-exercise-run.png`、`03b-lesson-rubric-feedback.png`、`04-lesson-results-after-reload.png`
  - 练习与闪卡：`05-course-practice-tab.png`、`06-practice-card.png`、`07-practice-rate-preview.png`、`08-practice-done.png`
  - 检查：`09-check-intro.png`、`10-check-question.png`、`11-check-results-paper.png`、`12-check-ask-missed-chat.png`、`13-teachback-followup.png`、`14-check-mark-failed-offline.png`、`15-check-mark-retried.png`
  - 成绩与准备度：`16-grades-view.png`、`17-grades-exam-need.png`、`18-grades-aim-after-reload.png`、`19-today-grades-card.png`、`20-deadline-readiness-vs-grade.png`
  - Today 与计划：`21-today-after-study.png`、`22-today-plan-updated.png`、`22b-today-overdue-nudge.png`、`22c-course-pace-card.png`
  - 任务：`23-tasks-board.png`、`24-tasks-new-card.png`、`25-task-page.png`、`26-task-page-after-reload.png`、`27-task-doing-after-reload.png`
  - 日历：`28-calendar-week.png`、`29-calendar-month.png`、`30-calendar-agenda.png`、`31-calendar-peek.png`、`32-calendar-plan-my-week.png`
  - 截止日期与设置：`33-deadline-page.png`、`34-course-deadlines.png`、`35-settings-preferences.png`
  - 多端视口：`36-today-phone-390.png`、`37-calendar-phone-390.png`、`38-tasks-phone-390.png`、`39-grades-phone-390.png`、`40-today-tablet-768.png`、`41-calendar-tablet-768.png`
- 测试：`apps/web/test/e2e-m3b.mjs`、`apps/web/test/m3b-acceptance.test.ts`。

## 8. 合并状态与后续

- 本 PR 仅新增测试、证据与报告（`apps/web/test/m3b-acceptance.test.ts`、`apps/web/test/e2e-m3b.mjs`、`docs/qa/m3-acceptance-report-b.md`、`docs/qa/m3-b-evidence/`），**不改产品代码、不改 `exported/` 覆盖层**。
- 本地校验：`pnpm --filter @bilimind/web typecheck` 通过；`pnpm test` 全仓 exit 0（core 55 · player 73 · engine 209 + 3 skipped · cli 12 · companion 214 · web 64 + 5 expected fail）；`node apps/web/test/e2e-m3b.mjs` 全部断言通过 + 18 XFAIL。
- 缺陷（§3）交 @trigger 按 owner 路由；修复后把对应 XFAIL/`it.fails` 守卫转正为普通断言即完成复验。D-12（代码沙箱）与 D-11（双批次）影响面最大，建议优先；D-1 涉及全部课内题型即时反馈。
- 复验触发条件：D-1/D-3/D-4/D-5/D-10/D-11/D-12/D-13 任一修复 PR 合入后，重跑 `node apps/web/test/e2e-m3b.mjs` 与 `pnpm --filter @bilimind/web exec vitest run test/m3b-acceptance.test.ts`。
