# M3 验收报告 B（最终版）— 练习/复习与计划/任务/日历（DEV-54 / DEV-80）

- **日期**：2026-12-25（复验）
- **验收人**：@filter（独立验收，未参与实现）
- **验收范围**：`docs/product/bilimind-self-hosted-web-acceptance-criteria.md` 中 M3 标签的 24 条 AC：`AC-PRC-01..12`、`AC-PLN-01..09`（`AC-PLN-09` 为 P1，单列）、`AC-HOME-03`、`AC-HOME-04`、`AC-AI-08`。不含 DEV-53（笔记/白板）范围。
- **验收对象**：main `f538420406074293a8daf474959748c54c93f9fc`（已含 D-1..D-14 全部修复与 PR #61 `439a0a0` 的 D-15 修复及守卫转正；PR #58 `53723f9` 的终验版报告与证据已合入）+ 本 PR 分支（仅更新报告，**不改产品代码、不改测试**）。
- **状态声明**：本报告为 D-15 修复后的最终复验版，取代 2026-12-25 终验版（基线 `658ce19`，结论 22 通过 / 2 部分 / 0 失败 / 0 unknown，门槛未达成）。全部结论基于本机运行（真实 web host + 真实 Chromium + 本地 fake provider）；CI 证据范围见 §1。

| 项 | 值 |
|---|---|
| main SHA（被验/实测） | `f538420406074293a8daf474959748c54c93f9fc`（`test(qa): M5-B round 2 — promote 9 it.fails against DEV-123, refresh report and e2e (DEV-121) (#109)`）；复验期间 main 前进到 `60d2bd2`（仅 #94 改 `apps/web/test/e2e-m4a.mjs` 一个测试文件，不涉及 M3-B 被测对象） |
| main CI（`f5384204`） | run `51750100138`：**success**（verified：`gh run list --workflow ci.yml --branch main`） |
| 验证分支 | `agent/filter/dev-80-m3b-gate-final`（本 PR） |
| 构建对象 | `apps/web/dist/main.cjs`（1.1.0，5213 KB）+ `apps/web/dist/folder-worker.cjs`（5467 KB）+ `pnpm --filter @bilimind/web spa` 生成的 SPA（`apiBase=/api`） |
| 环境 | Windows 11 Pro for Workstations 10.0.26200（系统时区 `Asia/Shanghai`，UTC+8）· Node v24.22.2 · pnpm 10.18.1 · Chrome（playwright-core 1.64.1，headless，`channel: chrome`）· 本地 OpenAI 兼容 fake provider（零花费）· Docker daemon 不可用 · 无 Operator 真实 provider key |
| 外网核对 | host 进程仅访问 `127.0.0.1`（fake provider）；M3-B 浏览器仅访问实例源，**0 次** `bilimind.com` 或第三方请求；D-9 同意门验证中仅在学习者点击 Allow 后访问 `cdn.jsdelivr.net`（AC-PRC-09 要求的运行时下载） |
| API 级回归 | `apps/web/test/m3b-acceptance.test.ts`：**21 passed (21)**，exit 0（D-15 守卫已由 `it.fails` 转正为普通 `it` 并通过） |
| 浏览器 E2E（M3-B） | `apps/web/test/e2e-m3b.mjs`（`M3B_SCREENSHOTS=0`）：**165 PASS / 0 FAIL / 0 XFAIL**，exit 0；关键断言 `rows=4 batches=1 answered=4`、`check_write=2` |
| 浏览器 E2E（M1 门） | `apps/web/test/e2e-m1.mjs`：**30 PASS / 0 FAIL**，exit 0 |
| 浏览器 E2E（D-9 同意门） | `apps/web/test/e2e-d9-consent.mjs`：**75 PASS / 0 FAIL**（exit 0，基线 `658ce19` 终验记录；日志 `d9-consent-e2e-run.txt`） |
| 时区边界回归 | `apps/companion/test/{zone,startup-zone}.test.ts`：**10 passed**（D-14 复验，基线 `658ce19` 终验记录） |

## 结论

**本包 M3 门槛：达成。** 24 条 AC：**通过 24 · 部分 0 · 失败 0 · unknown 0**。

- **D-1..D-14 全部复验通过**（基线 `658ce19` 终验，修复 PR 均已合入 main；本次 `f5384204` 复跑 `m3b-acceptance.test.ts` 与 `e2e-m3b.mjs` 全绿，无回退），详见 §3.0 关闭表。
- **D-15（原唯一阻塞项）已修复并复验通过**：PR #61（DEV-84，merge `439a0a0`）将 `openSitting()` 对 `purpose="cold"` 的批次匹配改为只按目的与主题范围，不再要求 `deadline_id` 相等（`prepare` 仍绑定各自 deadline）。`m3b-acceptance.test.ts` 的 D-15 守卫由 `it.fails` 转正为普通断言（断言未改）并通过；`e2e-m3b.mjs` 的单批次断言 `AC-PRC-04/PRC-11 the sitting is one batch of four checks, each answered and marked once` 通过：`rows=4 batches=1 answered=4`，`provider calls … check_write=2`（1 次 cold + 1 次 teach-back）。`AC-PRC-03`、`AC-PRC-11` 转为**通过**。详见 §3.1。
- **T-1（测试缺陷，非产品缺陷；已由 main 的 #57 修复）**：`day()` 已按 `hostZone` 计算，本次复跑 native 与 UTC 均 21 passed。详见 §3.2。
- **遗留 unknown（U-1 真实 provider key、U-3 官方托管对照、U-6 Docker/HTTPS）不阻塞本口径；U-2 已关闭；U-5 归属 M5。** 见 §6。

## 1. 验证环境与命令（可复现）

本次最终复验（main `f5384204`）：

```sh
pnpm install --frozen-lockfile                    # Done in 11s
pnpm --filter @bilimind/web spa                   # 成功
pnpm --filter @bilimind/web build                 # dist/main.cjs 5213 KB + dist/folder-worker.cjs 5467 KB
pnpm --filter @bilimind/web exec vitest run test/m3b-acceptance.test.ts   # 1 file, 21 passed (21)，exit 0
M3B_SCREENSHOTS=0 node apps/web/test/e2e-m3b.mjs  # exit 0：165 PASS / 0 FAIL / 0 XFAIL
node apps/web/test/e2e-m1.mjs                     # exit 0：30 PASS / 0 FAIL
```

基线 `658ce19` 终验（证据与截图来源，输出见 `docs/qa/m3-b-evidence/`）：

```sh
pnpm --filter @bilimind/web typecheck             # exit 0
pnpm --filter @bilimind/web test                  # 6 files, 87 passed | 1 expected fail (88)（当时含 D-15 it.fails 守卫）
node apps/web/test/e2e-m3b.mjs                    # 第 1 次 exit 1：164 PASS / 1 FAIL（D-15）/ 0 XFAIL；第 2 次 165 PASS / 0 FAIL
D9_SCREENSHOTS=0 node apps/web/test/e2e-d9-consent.mjs   # exit 0：75 PASS / 0 FAIL
pnpm --filter @bilimind/companion exec vitest run test/zone.test.ts test/startup-zone.test.ts  # 10 passed
```

- **CI 证据范围（如实写明）**：main `f5384204` 的 CI run `51750100138` 为 success，覆盖 `test (ubuntu-latest / windows-latest)`（`pnpm typecheck`、`pnpm test` — **包含 `apps/web/test/m3b-acceptance.test.ts`**、`pnpm build`、skill playbooks）与 `web smoke (ubuntu-latest)`（`smoke.mjs`、`e2e-m1.mjs`、`e2e-m2-nonchat-ai.mjs`、`e2e-m3a.mjs`、`e2e-dev110-sheet-slow-tap.mjs`、`e2e-dev112-ask-rename.mjs`，strict）。**`e2e-m3b.mjs` 与 `e2e-d9-consent.mjs` 未接入 CI `web smoke`**；本报告中这两项的浏览器结论为**本机证据**，CI 绿灯不覆盖它们（D-15 即为 CI 未覆盖、本机 E2E 才暴露的案例）。本 PR 的 CI 状态以 PR 页 checks 为准。
- **E2E 架构**：`e2e-m3b.mjs` 启动真实 `apps/web/dist/main.cjs`（preload shim 把 `api.deepseek.com` / `openrouter.ai` 重定向到本地 fake provider 并记录 host 访问），真实 Chromium 驱动桌面 1440×900、平板 768×1024、手机 390×844 三视口；截图写入 `docs/qa/m3-b-evidence/`（本次复验以 `M3B_SCREENSHOTS=0` 运行，不改动已入库截图）。
- **数据种子**：全部通过真实 API 播种（课程提案、5 个主题 + 词汇主题、生成的课时、截止日期、过去 2 天的课程场次与今天的一场课、2 张到期卡片）；AI 回复（出题/判分/追问/rubric）全部来自 fake provider，零花费。
- **断言脚本**：`m3b-acceptance.test.ts` 走真实 `createWebHost -> createApi -> SQLite`，覆盖题型/判分/历史、check 范围/续答/引用/失败重试、闪卡复习日志与到期计数、readiness 与成绩对比、计划/槽位/时区边界、任务与截止日期 CRUD、以及已转正的 D-15 守卫。
- **XFAIL 状态**：main 的 `e2e-m3b.mjs` 已无任何 `xfail()` 调用点（`0 known-defect guard(s) XFAIL`；`xfail` 函数与计数为遗留死代码，见 §5 O-5）；`m3b-acceptance.test.ts` 无 `it.fails`（D-15 守卫已转正，21/21 普通断言通过）。

## 2. 24 条 AC 判定矩阵（终判）

证据约定：`e2e` = `apps/web/test/e2e-m3b.mjs`（`f5384204` 复验，165 PASS）；`d9` = `apps/web/test/e2e-d9-consent.mjs`；`api` = `apps/web/test/m3b-acceptance.test.ts`（21 passed）；截图位于 `docs/qa/m3-b-evidence/`。判定：通过 / 部分 / 失败 / unknown。

| AC | 优先级 | 终判 | 证据 | 备注 |
|---|---|---|---|---|
| AC-PRC-01 | P0 | 通过 | `e2e`（十种官方题型均渲染并 `POST /assessments/:id/attempt` 201；刷新后逐项回显 2 attempts/1 attempt；`all eight quiz checks pass and show 8/8 passed`）；`api`「a generated lesson exposes every assessment kind …」 | D-1、D-12 已修：提交当场显示 `Passed/Not yet`、代码题 `1/1 passing`。截图 01、03、03b、04 |
| AC-PRC-02 | P0 | 通过 | `e2e`（Practice `Check now` → `/app/check?subject=…&from=…`；Deadlines 入口 → `/app/check?deadline=…`；课时 `Explain it back` → `/app/check?purpose=teach&topics=…`；Today/截止日期入口）；`api`「starts checks per scope …」 | 入口与范围均正确；跨入口复用同一开放 sitting（D-15 已修，见 AC-PRC-03/11） |
| AC-PRC-03 | P0 | 通过 | `e2e`（整页加载 `POST /checks=1 check_write=1`，显示 `4 questions`；课时内点 `Explain it back` 单次进入 `POST /checks=1 check_write=1`，`explain rows=1`；刷新续答 `2 of 4`；跨入口单批次 `rows=4 batches=1`、`check_write=2`）；`api`「starts checks per scope …」及 D-15 守卫（21 passed） | D-11、D-15 已修：同一批到期主题在任意入口复用同一 sitting |
| AC-PRC-04 | P0 | 通过 | `e2e`（wrong → 当场 `Not yet` + `Try again`；right → 当场 `Passed` + `Try a different answer`；刷新显示 `2 attempts` 与解析；单批次 `rows=4 batches=1 answered=4`）；`api` 提交/重答/历史/最佳分用例 | D-1、D-15 已修。截图 02、04 |
| AC-PRC-05 | P0 | 通过 | `e2e`（客观题程序判定；rubric 短答 `80 / 100` + 引用原文反馈 + `Motion verbs`/`Agreement` 逐条；essay/project 同；自评 `Marked complete by you` 且无分数；`Couldn't mark this one`+Try again，重试只判一次）；`api`「subjective kinds are rubric-marked …」「… grader has no key never makes up a score」 | D-1/D-12 已修，课内反馈即时可见、代码题 `Passed`。截图 03b、11、14、15 |
| AC-PRC-06 | P0 | 通过 | `e2e`（试卷 `You wrote:`/`The answer:`/反馈；来源 chip 标题 `Lesson · Passato prossimo: “Essere pairs with verbs of motion.”`；点击来源打开课时）；`api`（`source.node_id`/`label`/`quote`） | 截图 11 |
| AC-PRC-07 | P0 | 通过 | `e2e`（评分预览 `Again in 1 min · Hard in 6 min · Good in 10 min · Easy in 8 d`；`2 answers … 2 remembered`；服务端 `fsrs`/`due_at`/`last_review_at`；Due 2→0 且 Practice 一致；`Nothing to review right now`）；`api`（复习日志幂等/旧记录不覆盖新记录） | 截图 06–08 |
| AC-PRC-08 | P0 | 通过 | `api`（readiness 仅由冷检查计算、错误主题回计划、`readiness_said` 写入）；`e2e`（`Readiness said 50%. You got 74%.`、`Checked · N of N right`/`Missed in …`、Today 成绩卡） | 截图 16、19、20 |
| AC-PRC-09 | P0 | 通过 | `e2e`（JS 代码题 `Run 1 check` → `1/1 passing`，提交 `Passed`，`10/10 passed` 课时自动完成；`AC-PRC-09 boundary` Python 代码块保留 tests + code item）；`d9` **75 PASS**（同意前 0 次 `cdn.jsdelivr.net`；`Not now` 不下载且 Run 再次询问；Allow 按语言记住并刷新保持；JS/HTML 不询问；CDN 被拦截/离线给出原因与 Retry；无 Web Worker 提示不支持；7 locale 同构；覆盖 /sandbox、课时代码题、工作区 sandbox、页面代码块）；`api`「a Python code block … is kept」 | D-9、D-12 已修；首次下载提示/同意与失败原因已验证（原 U-2 关闭）。截图 03、04；日志 `d9-consent-e2e-run.txt` |
| AC-PRC-10 | P0 | 通过 | `e2e`（check 页 `{dock:false, askBox:false, askLink:false}`；离开后恢复）；`api`（check wire 不含 `expected`/`rubric`/`material`，`revealed` 仅判分后出现） | 截图 09、12 |
| AC-PRC-11 | P0 | 通过 | `e2e`（刷新 `2 of 4` 从下一题续答；离线保留答案 + `Couldn't mark this one`+`Try again`；恢复后同题只判一次 `answered=1 result=right`；`explain rows=1`；单批次断言 `AC-PRC-04/PRC-11 the sitting is one batch of four checks, each answered and marked once` → `rows=4 batches=1 answered=4`）；`api`（answer 幂等、失败保留答案、日志幂等、D-15 守卫） | 刷新/断网/失败重试/不重复计分/跨入口单批次全部通过（D-15 已修） |
| AC-PRC-12 | P0 | 通过 | `e2e`（权重 30% + 分数 74 → `74% so far`、`70% still to come: Final.`、`you need about 69% on what's left`；目标分输入 85 刷新后保持，`To finish on 85% overall, you need about 90%`；Today 卡片同步；`The score you need` 随 grade 变化）；`api`（`subjects.grade_target` 持久化、`readiness_said`） | D-5 已修。截图 16–19 |
| AC-PLN-01 | P0 | 通过 | `e2e`（移除样例后 `GET /today` 自动生成真实计划；显式 rebuild 得 `check/lesson/prepare/review` 4 项；`Add a task`、`Mark done` 刷新保持、`Move to tomorrow` 保持、逾期 nudge `1 task is behind` + `Move one`）；`api`「builds the day from real rows …」「after DELETE /companion/samples, Today builds …」 | D-10 已修（墓碑行不再冻结当日计划）。截图 21、22、22b |
| AC-PLN-02 | P0 | 通过 | `e2e`（pace 卡 `Move to` 保存 `ends_on 2027-01-24 -> 2027-02-07`；`Add …` 新 slot `slots 0 -> 1`；计划重绘 `plan tasks=5`；周/月视图）；`api`「study slots and the goal drive the week plan …」「PaceCard Move to … accepted」 | D-13 已修。说明：目标完成日/可用时间的 UI 入口仍是“落后”时的 pace 卡（O-2） |
| AC-PLN-03 | P0 | 通过 | `e2e`（周视图含 classes/deadlines/plan 块；翻周与回位；月视图含截止日期与班级/学习计数、点日进周；`All deadlines` 列表；点条目 → 截止日期对象）；`api`（session/deadline/plan 数据源） | 截图 28–31 |
| AC-PLN-04 | P0 | 通过 | `e2e`（看板三列；清单步骤保存；优先级/清单/备注刷新保持；`Move to Doing` 刷新保持；列表视图；搜索过滤与空态；删除）；`api`（`priority`/`started_at`/`checklist`/`starts_at` 持久化） | D-4 已修。截图 23–27 |
| AC-PLN-05 | P0 | 通过 | `e2e`（截止日期页 `Edit deadline` / `Delete deadline` 控件；课程 Deadlines 视图权重/日期/standing；跨页一致）；`api`（create/edit/delete + `Changed by you.` 溯源 + 删除 404） | D-6 已修。截图 33、34 |
| AC-PLN-06 | P0 | 通过 | `e2e`（`Plan my week` 保留手工移动块：`re-planned=0 tomorrow=1`；pace 卡改目标/加时段后重绘）；`api`「rebuild after moving a planned block does not plan a second copy …」 | D-3、D-13 已修。截图 32 |
| AC-PLN-07 | P0 | 通过 | `e2e`（Settings 时区可修改 `controls=2`；日期格式设置可修改 `controls=1`）；`api`（Kiritimati/Pago Pago 边界决定卡片归属日；非法时区 422；周重复学习时段）；`companion` `zone.test.ts` + `startup-zone.test.ts` **10 passed**（goal > preference > computer、无 active goal 时设置时区贯穿 host） | D-7、D-14 已修。截图 35 |
| AC-PLN-08 | P0 | 通过 | `e2e`（昨日未完成任务 `1 task is behind` + `Move one` 修复并并入今日；逾期截止日期 rose 标记；Today/Week/Coming up/逾期四态区分）；`api`（逾期截止日期口径） | 截图 22b、23 |
| AC-PLN-09 | P1 | 通过 | `e2e`（Settings 两个旧开关 + 四个提醒开关与默认值（Share 行为 DEV-93 后的单用户事实行）；保存完整四键对象、刷新与第二会话一致；失败回滚；铃铛未读点、Activity 列表与已读持久化、Mark all read、404；N1/N2/reminders off 文案；首载/轮询失败 U3 与 Try again；U1 无 Notification API、U2 非安全上下文、D1/D2/D3/D1′/OK 权限态；新行仅弹一次；7 locale 无原始 key） | D-8 已修（#27/#32/#45/#46）。截图 35、42 及运行日志 |
| AC-HOME-03 | P0 | 通过 | `e2e`（完成课时 + 检查 + 复习后 Today：Hero 指向下一对象、Week 含班级/计划块、`74%` 成绩与所需分数、`Coming up` 含 Final 与准备度 20%）；`api`（readiness/成绩真实写入） | 截图 19、21 |
| AC-HOME-04 | P0 | 通过 | `e2e`（`Coming up` → `/app/d/<finalId>`；Today pick → 课程/课时；Week 标题 → `/app/calendar`；班级块 → `/app/courses/<id>` 并打开该班 lecture note（地址规范为 `?open=note:<id>`）；新增/完成/延后后 Today 一致） | 自建任务行按官方设计不跳转（O-3）。截图 21、22 |
| AC-AI-08 | P0 | 通过 | `e2e`/`api` 同 `AC-PRC-05`：选择/多选/填空/数字/排序程序判定；简答/论述/项目 rubric 分项+分数+通过状态+引用原文反馈；重提交重新判分；teach-back 追问后判分；`Ask about what I missed` 带入错题与作答；判分失败（无 key / 500 / 断网）明确说明且不造分；代码题 `Passed` | D-1/D-12 已修。口语题判分按 AC 归属 M5（AC-CRT-13）。截图 03b、11、12–15 |

**计数**：通过 **24** · 部分 **0** · 失败 **0** · unknown **0**（共 24 条；其中 P1 1 条 `AC-PLN-09` 通过）。

## 3. 缺陷关闭表与终验发现

### 3.0 D-1..D-15 关闭表（D-1..D-14 基于 main `658ce19` 终验复验；全部修复已在 main，`f5384204` 套件复跑无回退）

| 缺陷 | 首验结论 | 修复 PR / merge SHA | 终验复验来源（verified） |
|---|---|---|---|
| D-1 课内提交当场不回显 | AC-PRC-04 失败 | #41 `a74db5c` | `e2e`：`AC-PRC-04 a wrong answer shows Not yet in the same session`、`a wrong answer offers Try again`、`a passed answer shows Passed and Try a different answer at once`、刷新 `2 attempts` |
| D-2 原始 i18n key `today.confidence.own` | AC-PLN-05 部分 | #43 `b0e9ecf` | `e2e`：`D-2 the source standing on a deadline page is translated, not a raw i18n key` |
| D-3 `Plan my week` 重排已移动块 | AC-PLN-06 部分 | #29 `51b0ab1` | `e2e`：`AC-PLN-06 "Plan my week" leaves a block moved by hand … re-planned=0 tomorrow=1`；`api`：`AC-PLN-06 rebuild after moving …` |
| D-4 任务字段被行规则裁剪 | AC-PLN-04 失败 | #29 `51b0ab1` | `e2e`：`priority and checklist steps persist after a reload`、`card moved to Doing stays in Doing after a reload`；`api`：`AC-PLN-04 task fields the board writes … persist` |
| D-5 目标分 aim 不保存 | AC-PRC-12 部分 | #28 `0ed4e8d` | `e2e`：`the aim (target score) … persists after a reload`（value=85）、`what the rest needs follows the saved aim`；`api`：`the course aim (subjects.grade_target) … persists` |
| D-6 截止日期无修改/删除 UI | AC-PLN-05 部分 | #43 `b0e9ecf` | `e2e`：`AC-PLN-05 the deadline page offers edit and delete for date, time, course and kind`；`api`：`deadlines can be created, edited and deleted …` |
| D-7 时区只读、无日期格式设置 | AC-PLN-07 部分 | #43 `b0e9ecf` | `e2e`：`AC-PLN-07 the time zone can be changed from Settings`、`a date format setting exists and can be changed`；`api`：时区边界用例 |
| D-8 无提醒/通知设置与通道（AC-PLN-09） | AC-PLN-09 失败 | #27 `2da04be`（spec）· #32 `d753621`（host 生成/偏好）· #45 `30eb58e`（companion 设置/浏览器通道/Activity）· #46 `c69c495`（plan.ready 提醒） | `e2e`：AC-R-01..AC-R-14 全部 PASS（4 开关、保存/回滚、Activity、权限各态、仅弹一次、7 locale）；`docs/qa/m3-b-evidence/e2e-m3b-run.txt` |
| D-9 仅 JS 代码题 / 下载同意分支不可达 | AC-PRC-09 失败 | #34 `925fa00`（保留 python/sql/html）· #50 `a541c69`（按语言同意门）· #53 `9e79322`（同意门 E2E 守卫） | `e2e`：`AC-PRC-09 boundary: a Python code block … language=python`；`d9`：**75 PASS / 0 FAIL**（`d9-consent-e2e-run.txt`）；`api`：`a Python code block … is kept` |
| D-10 移除样例后当日计划冻结为空 | AC-PLN-01 部分 | #29 `51b0ab1` | `e2e`：`AC-PLN-01 after removing the samples, Today builds the new day plan from real data`；`api`：同名用例 |
| D-11 应用内进 `/app/check` 双批次 | AC-PRC-03 失败 | #41 `a74db5c` | `e2e`：`AC-PRC-03/PRC-11 opening a check from a lesson starts one sitting with one model call`（`POST /checks=1 check_write=1`）、`a teach-back sitting is one check, not a duplicate batch`（`explain rows=1`） |
| D-12 JS 代码题沙箱 `QuickJSUseAfterFree` | AC-PRC-09 失败 | #41 `a74db5c` | `e2e`：`AC-PRC-09 a JavaScript code exercise runs its check in the browser sandbox (1/1 passing)`、`all ten checks pass and the lesson completes itself` |
| D-13 `finish_kind:"none"` 目标 PATCH 422 | AC-PLN-02 部分 | #29 `51b0ab1` | `e2e`：`AC-PLN-02 moving the finish line saves the goal's new end date`；`api`：`AC-PLN-02 the PaceCard "Move to ..." patch … is accepted` |
| D-14 无 active goal 时时区偏好未贯穿 host 计算/刷新 | 首验后新增（DEV-77） | #48 `bd13968`（host 读取偏好）· #51 `94f3db7`（companion 启动应用偏好） | `apps/companion/test/zone.test.ts` + `startup-zone.test.ts`：**10 passed**；`e2e`：`AC-PLN-07 the time zone can be changed from Settings` |
| D-15 Hero 预取的 check sitting 不被跨范围入口复用 | 终验新发现：阻断 AC-PRC-03/11（判 P1） | #61 `439a0a0`（DEV-84）：`openSitting()` 对 `cold` 按目的+主题范围复用，`prepare` 仍绑 deadline；守卫 `it.fails`→`it` | `api`：**21 passed (21)**，含 `D-15 guard: a subject-scoped cold check reuses the open deadline-scoped sitting instead of writing a second batch`；`e2e`：`AC-PRC-04/PRC-11 the sitting is one batch of four checks, each answered and marked once  rows=4 batches=1 answered=4`、`check_write=2` |

另：#31 `658ce19`（CI strict-skip M2/M3 browser e2e；`m2-nonchat-ai` 入 CI）、#42 `68a8505`（E2E 时序/定位器修复）、#57 `6f5f4af`（T-1）与 #58 `53723f9`（终验版报告/证据/守卫）已随 main 生效。

### 3.1 D-15（已修复并复验通过）— Today Hero 预取的 check sitting 不被跨范围入口复用：8 行 / 2 批 / 2 次模型调用

- **发现时环境（终验基线）**：main `658ce19`；Windows 11；Node v24.22.2；host 默认时区 `Asia/Shanghai`；真实 web host + 本地 fake provider；浏览器为 `e2e-m3b.mjs`（真实 Chromium）。
- **最小复现（API 级，发现时确定性 2/2 次运行）**：
  1. 建课程（2 个主题：Passato prossimo、Ordering food）→ 建 `Quiz 1` 截止日期（`topic_ids` 覆盖两主题，2 天后到期）→ 为两主题各建 2 天前的课程场次（使两主题到期，可冷检查）。
  2. `GET /api/companion/today?date=<today>` → 今日计划出现 `kind="check"` 任务，`deadline_id=<Quiz 1>`（Today Hero 即据此预取；`Hero.vue:166-175` 发送 `{purpose:'cold', deadline_id}`）。
  3. `POST /api/companion/checks {purpose:"cold", deadline_id:<Quiz 1>}` → **201**，batch A，4 题。
  4. `POST /api/companion/checks {purpose:"cold", subject_id:<课程>}`（课程 Practice「Check now」的真实请求体）→ 修复前 **201**，batch B，4 题；**期望 200 并复用 batch A**。
  5. `GET /api/companion/checks` → 修复前 `purpose=cold` 共 **8 行 / 2 个 batch_id**，`deadline_id` 集合为 `[null, <Quiz 1>]`。
  - 证据（发现时）：`docs/qa/m3-b-evidence/d15-api-repro.txt`（2026-12-24T16:26:53Z 采集）；`docs/qa/m3-b-evidence/e2e-m3b-run.txt` 第 57 行：`FAIL AC-PRC-04/PRC-11 the sitting is one batch of four checks, each answered and marked once  rows=8 batches=2 answered=4`。
- **期望**：Today Hero 为今日 `check` 任务预取的开放 sitting 与「同到期主题」的任何入口（课程 Practice → `subject_id` 范围；默认 `/app/check` → 全部课程范围）共享同一批次：1 批 / 4 行 / 1 次模型调用。
- **修复前实际**：产生第二批 4 行、第二次模型调用与 1 个孤儿开放批次（8 行 / 2 批）。已作答批次的判分、历史、readiness（50% / checked=2）不受影响；但用户自配模型被重复计费，且孤儿批次为未作答开放 sitting。
- **发现时频率**：API 级 2/2 次运行 100% 复现；浏览器 E2E 2 次全量运行中 1 次失败 / 1 次通过（取决于 Today 页在播种期间的实时刷新是否成功触发 Hero 预取并先于检查页请求落库）。
- **根因（inferred，已被修复证实）**：`apps/companion/overlay/shell/src/api/proof/checks.ts` 的 `openSitting()` 要求批次内每行 `(c.deadline_id ?? null) === deadlineId` 严格相等；Hero 预取带 `deadline_id`，而 Practice / `check.vue` 从 `subject` 或默认范围进入时 `deadlineId=null`，同一组到期主题无法命中复用。
- **修复（#61 `439a0a0`，DEV-84）**：`openSitting()` 对 `purpose === 'cold'` 只按目的与主题范围匹配、不再比较 `deadline_id`；`prepare` 等其它目的仍绑定各自 deadline。`apps/companion/test/proof.test.ts` 新增 45 行回归用例；`m3b-acceptance.test.ts` 的 D-15 守卫由 `it.fails` 转正为普通 `it`（断言未改）。
- **修复后复验（main `f5384204`）**：`m3b-acceptance.test.ts` **21 passed (21)**（含 D-15 守卫）；`e2e-m3b.mjs` **165 PASS / 0 FAIL**，单批次断言 `rows=4 batches=1 answered=4`、`provider calls by kind: … check_write=2`。`AC-PRC-03`、`AC-PRC-11` 判通过。

### 3.2 T-1（测试缺陷，非产品缺陷；已由 main 的 #57 修复）— `m3b-acceptance.test.ts` 的 `day()` 用 UTC 日期，与 host 本地时区在本地 00:00–08:00 跨日

- **发现时环境**：main `658ce19`；本机系统时区 `Asia/Shanghai`（UTC+8）；运行时刻本地 2026-12-25 00:17（UTC 2026-12-24 16:17）。
- **复现**：`pnpm --filter @bilimind/web exec vitest run test/m3b-acceptance.test.ts`（native 时区）→ **2 failed / 18 passed**：`AC-PLN-02 / PLN-06 study slots and the goal drive the week plan …`（`lesson` 为 `undefined`）与 `AC-PLN-01 after DELETE /companion/samples …`（`tasks=0`）。同一命令 `TZ=UTC` → **20 passed**。证据：`vitest-acceptance-native-tz-before-fix.txt`。
- **期望 / 实际**：测试应请求 host 认为的“今天”；实际 `day()` 取 UTC 日期（`toISOString().slice(0,10)` = 12-24），而 host 默认 `browserZone()`（`zone.ts` / `time.ts`）为本地时区，`dayKey(now)` = 12-25，于是 `rebuild(12-24)` 落在 `goal.starts_on=12-25` 之前，被 `lessons()` 跳过。
- **修复**：main 的 #57（DEV-81，`6f5f4af`）将 `day()` 改为按 `hostZone` 计算（`Intl.DateTimeFormat(..., { timeZone: hostZone })`，与 host 默认时区同口径），断言未改动。修复后（`f5384204` 复验）：native 与 `TZ=UTC` 均 **21 passed (21)**。
- **说明**：产品侧时区口径（无 goal 时区/无设置时用本机时区）为既有设计（D-14 已验证设置时区优先级），不改产品代码。

## 4. 横切项核对

| 项 | 结果 | 证据 |
|---|---|---|
| 0 `bilimind.com` 出站 | 通过 | `e2e`：host 访问记录仅 `api.deepseek.com`（被 shim 重定向到 `127.0.0.1`）；浏览器 M3-B 仅实例源（0 第三方）。`d9`：仅 Allow 后访问 `cdn.jsdelivr.net`（AC-PRC-09 运行时），仍 0 `bilimind.com` |
| 检查隔离（无笔记/助手、无答案泄露） | 通过 | `AC-PRC-10` E2E 断言；check wire 不含答案/评分标准 |
| 三端视口 | 通过 | 390×844：Today / Calendar / Tasks / Grades / Reminders 无横向滚动；768×1024：Today、Calendar 无横向滚动（截图 36–42） |
| 数据持久化（刷新/重登） | 通过 | 题型 attempts、任务字段、成绩/aim、提醒偏好、check 续答均在刷新后保持；host 重启口径沿用 M1/M2 |
| 代码沙箱首次下载同意/失败提示 | 通过（原 U-2 关闭） | `e2e-d9-consent.mjs` 75 PASS；`e2e-m3b` Python 边界与 JS 运行 PASS |
| 真实 provider key | unknown | 无 Operator key；见 §6 U-1 |
| 页面错误 / 控制台 | 通过（有预期内错误注入） | `no page errors across the M3 pass`；500 错误为 AC-R-03 保存失败回滚与 AC-R-10 通知加载失败态的**故意注入**，不是产品错误 |
| 跨入口 check 单批次 | 通过（D-15 已修） | `e2e`：`rows=4 batches=1 answered=4`、`check_write=2`；`api`：D-15 守卫 21 passed |

## 5. 观察项（不单独阻塞，交 @trigger / @wire 判断）

- **O-1（D-15 关联，已收敛）**：Today 页显示 `check` 任务时会在后台预取一次 cold sitting（`Hero.vue`，设计为每天最多一次）；D-15 修复后跨范围入口复用同一开放批次，不再产生重复批次或重复模型调用。
- **O-2**：调整目标完成日/可用时段的 UI 入口仍是进度落后时的 pace 卡；无通用的目标/时段编辑器（与首验一致，非缺陷）。
- **O-3**：Today 计划里的自建任务行按官方导出设计不跳转（`taskHref` 对 `own` 返回 null），其操作在 `…` 菜单与 Tasks 看板。
- **O-4**：日历列表视图（`All deadlines`）仅列截止日期；任务/复习在周/月视图呈现。
- **O-5**：`e2e-m3b.mjs` 仍保留已无调用点的 `xfail()` 函数与 `xfailed` 计数（汇总恒打印 `0 known-defect guard(s) XFAIL`）——守卫全部转正后的遗留死代码，建议单独 janitor PR 清理。
- **O-6**：`e2e-m3b.mjs` 的 `AC-PLN-01 after removing the samples…` 自动计划项数随 Today 页首次触发 `/today` 的时刻而变化（曾观测 `tasks=3` 与 `tasks=1`）；显式 `plan/rebuild` 稳定得到 4 项，断言（`>0`）稳定通过。
- **O-7**：e2e-m3b 的 `AC-R-01`（DEV-93 后 Share 行为单用户事实行）、`AC-HOME-04`（班级块地址规范为 `?open=note:<id>`）与 `AC-R-08`（等待铃铛未读点）三项守卫已在 #58 中按 main 当前行为更新/去时序化，全部通过。

## 6. unknown 清单与获取方式

| 编号 | 项 | 现状 | 获取方式 |
|---|---|---|---|
| U-1 | 真实 Operator provider（DeepSeek / OpenRouter）下的出题与 rubric 判分质量、费用对账 | **unknown**（无 Operator key） | 在 Settings → AI key 添加 Operator 自己的 key 后重跑 `node apps/web/test/e2e-m3b.mjs`（去掉 redirect shim 的 host 环境变量）；或人工走查 `m3b-acceptance.test.ts` 对应用例 |
| U-2 | Python/SQL/HTML 运行时首次下载提示/同意与 CDN 失败提示 | **已关闭（验证通过）** | `e2e-d9-consent.mjs` 75 PASS（`docs/qa/m3-b-evidence/d9-consent-e2e-run.txt`）+ `e2e-m3b` Python 边界 PASS |
| U-3 | 与 bilimind.com 官方托管 Web UI 的交接日一致性对照 | **unknown**（无官方账号/未访问） | Operator 用官方账号对照 Today / 练习 / 计划 / 任务 / 日历；本包以 `exported/` 组件与文案为事实基准 |
| U-4 | main / 本 PR 的 CI 状态 | **main 已验证**：`f5384204` run `51750100138` success（含 test ubuntu/windows、web smoke）；本 PR CI 以 PR 页 checks 为准 | 打开 PR 页查看 checks；注意浏览器 E2E（`e2e-m3b` / `e2e-d9-consent`）不在 CI web smoke |
| U-5 | 口语题判分与语音相关题 | 归 M5（AC-CRT-13） | M5 验收 |
| U-6 | Docker/HTTPS 部署形态下的上述流程 | **unknown**（本机 Docker daemon 不可用） | 按 `docs/self-hosting.md` 起 compose 后复跑 `e2e-m3b.mjs`（指向容器地址） |

## 7. 证据索引

- 最终复验（`f5384204`，本 PR 记录；`M3B_SCREENSHOTS=0` 不改动已入库截图）：`m3b-acceptance.test.ts` 21 passed；`e2e-m3b.mjs` 165 PASS / 0 FAIL（`rows=4 batches=1 answered=4`、`check_write=2`）；`e2e-m1.mjs` 30 PASS / 0 FAIL。
- `docs/qa/m3-b-evidence/e2e-m3b-run.txt`：终验第 1 次全量 E2E（`658ce19`，164 PASS / 1 FAIL D-15 / 0 XFAIL）。
- `docs/qa/m3-b-evidence/e2e-m3b-run-rerun.txt`：终验第 2 次全量 E2E（`658ce19`，165 PASS / 0 FAIL）。
- `docs/qa/m3-b-evidence/d15-api-repro.txt`：D-15 最小 API 复现输出（发现时 8 行 / 2 批）。
- `docs/qa/m3-b-evidence/d9-consent-e2e-run.txt`：D-9 同意门 E2E（75 PASS / 0 FAIL）。
- `docs/qa/m3-b-evidence/vitest-acceptance-native-tz-before-fix.txt`：T-1 修复前 native 时区失败记录（2 failed / 18 passed）。
- `docs/qa/m3-b-evidence/vitest-web-final.txt`：基线终验时 `pnpm --filter @bilimind/web test`（6 files, 87 passed | 1 expected fail）。
- 截图（`docs/qa/m3-b-evidence/`，45 张，来自基线终验运行）：
  - 题型与判分：`01-lesson-all-kinds.png`、`02-lesson-after-submit-reverted.png`、`03-code-exercise-run.png`、`03b-lesson-rubric-feedback.png`、`04-lesson-results-after-reload.png`
  - 练习与闪卡：`05-course-practice-tab.png`、`06-practice-card.png`、`07-practice-rate-preview.png`、`08-practice-done.png`
  - 检查：`09-check-intro.png`、`10-check-question.png`、`11-check-results-paper.png`、`12-check-ask-missed-chat.png`、`13-teachback-followup.png`、`14-check-mark-failed-offline.png`、`15-check-mark-retried.png`
  - 成绩与准备度：`16-grades-view.png`、`17-grades-exam-need.png`、`18-grades-aim-after-reload.png`、`19-today-grades-card.png`、`20-deadline-readiness-vs-grade.png`
  - Today 与计划：`21-today-after-study.png`、`22-today-plan-updated.png`、`22b-today-overdue-nudge.png`、`22c-course-pace-card.png`
  - 任务：`23-tasks-board.png`、`24-tasks-new-card.png`、`25-task-page.png`、`26-task-page-after-reload.png`、`27-task-doing-after-reload.png`
  - 日历：`28-calendar-week.png`、`29-calendar-month.png`、`30-calendar-agenda.png`、`31-calendar-peek.png`、`32-calendar-plan-my-week.png`
  - 截止日期、设置与提醒：`33-deadline-page.png`、`34-course-deadlines.png`、`35-settings-preferences.png`、`42-reminders-phone-390.png`
  - 多端视口：`36-today-phone-390.png`、`37-calendar-phone-390.png`、`38-tasks-phone-390.png`、`39-grades-phone-390.png`、`40-today-tablet-768.png`、`41-calendar-tablet-768.png`
- 测试：`apps/web/test/e2e-m3b.mjs`、`apps/web/test/m3b-acceptance.test.ts`（D-15 守卫已由 #61 转正为普通断言）、`apps/web/test/e2e-d9-consent.mjs`、`apps/web/test/e2e-m1.mjs`。

## 8. 合并状态与后续

- 本 PR 仅更新报告（`docs/qa/m3-acceptance-report-b.md`），**不改产品代码、不改测试/证据**。
- 本地校验（main `f5384204`）：`m3b-acceptance.test.ts` **21 passed (21)**；`e2e-m3b.mjs` **165 PASS / 0 FAIL / 0 XFAIL**；`e2e-m1.mjs` **30 PASS / 0 FAIL**。
- **门槛结论：达成**（24 通过 / 0 部分 / 0 失败 / 0 unknown）。D-15 已由 #61 `439a0a0` 修复并在 `f5384204` 复验通过；D-1..D-14 全部关闭且无回退。
- 遗留：U-1（真实 provider key）、U-3（官方托管对照）、U-6（Docker/HTTPS）维持 unknown，不阻塞 M3-B 口径；U-5 归 M5。请 @merge 复核本报告 PR 并收口 DEV-80 / DEV-54（M3）。
