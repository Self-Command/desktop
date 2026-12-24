# M3 验收 A 报告 — 笔记与白板（DEV-53）

- **日期**：2026-12-24（首轮验收）；**2026-12-24 复验**（D-5 / DEV-67 / PR #38；D-4 / DEV-69 / PR #39；D-1 / DEV-66 / PR #40；R1 / D-3 / DEV-73 / PR #44；D-7 / O-2 / DEV-71 / PR #47；D-2 / DEV-70 / PR #49）；**2026-12-25 终验**（main `658ce19`；R2 / AC-NOTE-06；R4 / AC-DATA-03；全部修复已合入 main）
- **验收人**：@filter（独立验收，未参与 M3 实现）
- **验收范围**：`docs/product/bilimind-self-hosted-web-acceptance-criteria.md` 中 M3 切片的 24 条 AC：`AC-NOTE-01`..`AC-NOTE-11`、`AC-BRD-01`..`AC-BRD-10`、`AC-CRS-03`、`AC-AI-09`、`AC-DATA-03`。不含 DEV-54（M3 验收 B：PRC / PLN / HOME-03/04 / AI-08）。
- **终验对象（2026-12-25）**：**main `658ce19`**（`git log -1` 核对，2026-12-24T15:51Z；全部修复 PR 已合入：PR #40 `adf41b2` D-1、PR #38 `a18f9a8` D-5、PR #39 `d892999` D-4、PR #44 `308f43b` D-3、PR #47 `9662ded` D-7/O-2、PR #49 `e9c1c06` D-2、PR #56 `9343d11` R4 裁定、PR #35 `1734c3e` R1–R3 裁定、PR #37 `dc65841` O-5、PR #52 `86ed2cb` O-5、PR #55 `4964922` DEV-79），合并 PR #30 分支 `agent/filter/dev-53-m3a-acceptance` 后的本地构建（`dist/main.cjs` 4823 KB）与本 PR 测试/报告。判定依据：`docs/product/m3a-ac-rulings.md`（R1–R4）与修订后的 AC 措辞。命令与结果见 §1「终验」、证据日志 `docs/qa/m3a-evidence/final-main/`、逐条核对见 §12。
- **主验对象（首轮）**：main `2dc00cd`（分支基点）+ 分支 `agent/filter/dev-53-m3a-acceptance`（`8e37bfb`）。验收时远端 main 为 `2da04be`，其相对 `2dc00cd` 的两个提交（`f800106` DEV-54 测试/报告、`2da04be` 提醒规格文档）**不触碰** `apps/companion` / `apps/web/src` / `packages` / `.github` / `deploy` / `server`（`git diff --stat` 为空），产品行为与验收基线一致。
- **复验对象（D-5）**：main `0ed4e8d` + **PR #38** 分支 `agent/palette/dev-67-stale-row-clobber`（`6dd30cc`，DEV-67 修复）+ 本 PR（`agent/filter/dev-53-m3a-acceptance`）的合并态（本地验证分支 `verify/d-5`）。**PR #38 与本 PR 均未合入 main；本轮结论基于本地构建与本地运行，无新 CI 证据。** 合并顺序：PR #38 先入 main，PR #30 再 update-branch——守卫用例从 SPA 的 `row-patch.ts` 取 payload、`e2e-m3a` 含双设备行冲突检查，缺 PR #38 时这两处为红（符合预期，见 §8）。
- **复验对象（D-1 / DEV-66）**：PR #40（分支 `agent/valve/dev-66-file-url-auth`，head `acacec8` = main `d753621` + 修复提交 `7656f52`，链接 DEV-66 / DEV-53）；集成验证树 `verify/dev-66-integration` = 本 PR `53318a8` + PR #40 `acacec8` + PR #38 `2079429` + PR #39 `76fb997`（均以 main `d753621` 为基，本地合并无冲突）。**以上 PR 均未合入 main；本轮结论基于本地构建与本地运行，无新 CI 证据。**
- **复验对象（D-7 / O-2 / DEV-71）**：PR #47（分支 `agent/palette/dev-71-board-ai-retry-and-starter-root`，head `b35cf6f`，基 main `51b0ab1`；仅新增 overlay 文件 `components/board/AiPopover.vue`、`companion/board/{ops,templates,starter-root}.ts` 与 `test/starter-root.test.ts`，`exported/` 0 改动）。在 PR #47 分支 `b35cf6f` 上本地构建并跑本 PR 的 `e2e-m3a.mjs` / `e2e-m3a-defects.mjs`；当前 main `bd13968` 相对其基的 2 个提交（`d753621` DEV-62、`bd13968` DEV-77）只改 shell API `handler` / `notifications` / `planner` / `store` / `zone` 及相应测试，未触碰 `components/board` 或 `board/*`，GitHub 报告 `MERGEABLE`。**PR #47 未合入 main；本轮结论基于本地构建与本地运行，无新 CI 证据。**
- **复验对象（D-2 / DEV-70）**：PR #49（分支 `agent/palette/dev-70-from-notion-import`，复验 head `f421ef5` = 修复 `a6af4aa` + `f421ef5`；`5dc7e65` 将 `origin/main` `d753621` 合入分支，**`d753621` 是合并基点而非合入目标**）；9 个文件全部位于 `apps/companion/overlay/` 与 `apps/companion/test/`，`apps/companion/exported/` 0 改动。**复验时点 PR #49 经 GitHub 查询为 OPEN、未合入 main**（当时 main `bd13968` 的树中没有 `overlay/app/pages/app/notion.vue` 与 `/companion/imports/notion` 路由）；**PR #49 随后于 2026-12-24T14:12:20Z 合入 main @ `e9c1c06`**——先 update-branch 将 main `55ffa49` 合入分支 → head `42aaddd`，再 squash 合入；squash 树与 `42aaddd` 完全一致，其中 8 个文件与复验 head `f421ef5` 逐字节一致，`handler.ts` 仅多 main `55ffa49` 带入的 2 行 DEV-72 `topic_id`，`exported/` 0 改动。验证树（复验时点）：隔离树 `verify/d-2` = PR #49 `f421ef5` + 本 PR `5c3d6fc`；全量集成树 `verify/d-2-integrated` = 本 PR `937a789` + 本次提交 + PR #49 `f421ef5` + PR #40 `acacec8` + PR #38 `2079429` + PR #39 `76fb997` + PR #44 `459ba4d` + PR #47 `b35cf6f`（本地合并；仅 `apps/companion/overlay/shell/src/api/handler.ts` 一处冲突：同时保留 PR #40 的 `uploadItem(req, origin)` 与 `answer(..., origin = ORIGIN)` 和 PR #49 的 `notionZip` 路由，其余自动合并）。**复验时点以上 PR 均未合入 main；本轮结论基于本地构建与本地运行，无新 CI 证据。**
- **交付 PR**：https://github.com/Self-Command/desktop/pull/30（ready for review，仅测试、证据与本报告；无产品代码、无 `exported/`、无 CI 改动）。
- **复验更新（D-4 / DEV-69，2026-12-24）**：在 `agent/filter/dev-53-m3a-acceptance` 合入 `origin/agent/palette/dev-69-gap-entry-topic-notes`（`4c8cca6`，PR #39）的本地验证树上复验：`defects` D-4 转 **FIXED**（`buttons=2 apiStatus=200 reason=null compared="Your notes, compared with Reading: memory."`）；`e2e-m3a` strict **111/111 PASS**；`m3a-acceptance.test.ts` **71 passed · 6 expected fail**；`@bilimind/companion test` **219 passed**（含 `gap-entry.test.ts` 5 例）。**AC-NOTE-07 / AC-AI-09 去掉 D-4 入口限制，判定为「通过」**；PR #39 由 Operator 决定合并，合并前 main 仍含 D-4。
- **复验更新（R1 / DEV-73，2026-12-24）**：本地验证树 `verify/dev-73` = main `51b0ab1` + **PR #44** `agent/palette/647a2d9745bd`（验证提交 `1f5ac03`，14 个新增文件全在 `apps/companion/overlay/`）+ **PR #38** `6dd30cc` + **PR #39** `4c8cca6`（本地合并；**未含 PR #40**）+ 本 PR 更新（扩展 `e2e-m3a.mjs` 25 项并更新本报告）。结果：`defects` **D-3 → FIXED**；`e2e-m3a` strict **137/137 PASS**；`typecheck` 6 包 Done；`@bilimind/companion test` 9 files · 227 passed；`@bilimind/web test` 7 files · 86 passed | 1 expected fail。**依据 DEV-68 R1 裁定（`docs/product/m3a-ac-rulings.md` §7），AC-BRD-01 由「部分通过（D-3）」改为「通过」**；PR #44 复验后于 2026-12-24T13:40:43Z 合入 main @ `308f43b`（squash，父 `bd13968`；合并前 head `aa2872e`，其树与 `308f43b` 一致；14 个 overlay 文件与 `1f5ac03` 逐字节相同，`exported/` 0 改动）。详见 §9。
- **环境**：Windows 11 Pro for Workstations 10.0.26200 · Node v24.22.2 · pnpm 10.18.1 · Chrome（playwright-core 1.64.1，headless）· 本地 OpenAI 兼容 fake provider（`apps/companion/test/fake-provider.ts`，零花费、零外网）· 无 Operator 真实 provider key。
- **构建对象**：`apps/web/dist/main.cjs`（首轮 4786 KB；D-1 集成验证树构建 4796 KB；D-7 / O-2 复验（PR #47 分支）4788 KB；D-2 隔离树（PR #49 分支）4813 KB；D-2 全量集成树 4816 KB；**终验 main `658ce19` + 本 PR 4823 KB**）+ `pnpm --filter @bilimind/web spa` 生成的 SPA。

## 结论

**M3-A 门槛：达成（终验，被验 main `658ce19` + 本 PR，2026-12-25）** —— 24 条 AC（NOTE-01..11、BRD-01..10、CRS-03、AI-09、DATA-03）：**通过 24 · 部分通过 0 · 失败 0 · unknown 0**。

**终验收敛的两条**（逐条判据核对见 §12.2 / §12.3）：
- **AC-NOTE-06 → 通过（R2 口径，DEV-68）**：按 `docs/product/m3a-ac-rulings.md` §2.5 逐条核对——经官方入口（助手快捷动作、选区 Ask、BubbleBar「Make a card」、缺口 Add callout、对话动作卡）真实调用 fake provider；生成 / 补全 / 改写 / 局部四类操作各有可复核证据（`e2e-m3a` 新增 R2 组 7 项：Continue writing → 新页面可重开、可编辑；Rewrite → 新页面可重开；Ask again 重新调用模型）；结果落盘为独立对象，可重开、编辑、再生成；不要求原地改写或编辑器内 Undo。AC-NOTE-03 备注改为「符合 R2 口径」。
- **AC-DATA-03 → 通过（R4 口径，DEV-76，Operator 已接受）**：按 `m3a-ac-rulings.md` §9.7 判据 1–6 逐条满足——文档面 Yjs CRDT（两设备笔记/白板并发零丢失）、行面不同字段（D-5 守卫 + e2e 双设备检查）、行面同字段（新增 `R4-3`：单行无副本、收敛为后到写入值）、删除 vs 旧副本（新增 `R4-4`：PATCH 404 → POST 409 `This was deleted.`，重启后不复活）、卡片时间序（新增 `R4-5`）、课时时长累加（新增 `R4-6`）；D-5 探针保持 FIXED（未绕过断言）。

**全部缺陷已修复并合入 main**（终验 `e2e-m3a-defects.mjs` **10/10 FIXED · 0 DEFECT · exit 0**）：D-1（PR #40 `adf41b2`）、D-2（PR #49 `e9c1c06`）、D-3（PR #44 `308f43b`）、D-4（PR #39 `d892999`）、D-5（PR #38 `a18f9a8`）、D-7 / O-2（PR #47 `9662ded`）；O-5 已由 PR #37（`dc65841`，DEV-72）与 PR #52（`86ed2cb`，DEV-75）合入 main。XFAIL / `it.fails` 标记已清零：`m3a-acceptance.test.ts` 0 个 `it.fails`（13/13 通过），`e2e-m3b.mjs` 0 XFAIL，`e2e-m3a-defects.mjs` 全部 FIXED。

**终验证据（main `658ce19` + 本 PR，命令与日志见 §1 / §6 / §12）**：`m3a-acceptance.test.ts` **13 passed (13)**；`TZ=UTC pnpm --filter @bilimind/web test` **7 files · 100 passed (100)**；`e2e-m3a` strict **146 PASS · 0 FAIL · exit 0**（139 + R2 新增 7）；`e2e-m3a-defects` **10 FIXED · 0 DEFECT · exit 0**；`e2e-m1` **29 PASS**；`e2e-m2a` **44 PASS**；`e2e-m3b` **165 PASS · 0 XFAIL**；`pnpm typecheck` 6 包 Done。

**剩余非阻塞 unknown / 边界**：U-1（真实 Operator provider 输出质量与计费，无 key）、U-3（真机 iOS/Android 打印/下载）、U-4（白板「Turn this board into notes」与 Revision map 打开后内容未单独执行）；另有测试侧观察 F-1（`m3b-acceptance.test.ts` 两条 planner 用例在非 UTC 时区本地跨日开始失败，§12.5；非产品缺陷、不属本 PR 改动范围）。

**历史轮次（保留记录）**：
- 首轮（main `2dc00cd`，2026-12-24）：24 条 AC → 通过 16 · 部分通过 8 · 失败 0 · unknown 0；9 个缺陷探针 DEFECT（D-1a..d、D-2、D-3、D-4、D-5、D-7）。
- 复验轮次（详见 §8–§11）：D-5 / DEV-67（PR #38）→ AC-DATA-03 仅余同字段残余（§8）；D-4 / DEV-69（PR #39）→ 入口限制解除；D-1 / DEV-66（PR #40）→ AC-NOTE-02/11/BRD-06 转通过；R1 / D-3 / DEV-73（PR #44）→ AC-BRD-01 转通过（§9）；D-7 / O-2 / DEV-71（PR #47）→ AC-BRD-07 转通过（§10）；D-2 / DEV-70（PR #49）→ AC-NOTE-09 按 R3b 转通过（§11）；复验后计数 **22 通过 · 2 部分通过（AC-NOTE-06、AC-DATA-03）· 0 失败 · 0 unknown**。
- 终验（2026-12-25，main `658ce19`）：R2 / R4 两条收敛 → **24 通过 · 0 部分通过 · 0 失败 · 0 unknown**（§12）。

| 缺陷 | 影响 AC | 终验状态（main `658ce19`） |
|---|---|---|
| D-1（P0）上传图片/文件不可显示/下载 | AC-NOTE-02/09/11、BRD-06 | **已修复并复验并入 main**（PR #40 `adf41b2`）；D-1a..e FIXED |
| D-2（P2）Notes「+ → From Notion」404 | AC-NOTE-09 | **已修复并复验并入 main**（PR #49 `e9c1c06`）；独立导入流程 25/25（§11） |
| D-3（P1）白板缺荧光笔/直线 | AC-BRD-01 | **已按 R1 补齐并复验并入 main**（PR #44 `308f43b`，§9） |
| D-4（P2）缺口入口仅 session 笔记 | AC-NOTE-07 / AI-09 | **已修复并复验并入 main**（PR #39 `d892999`） |
| D-5（P1）旧整行 PATCH 覆盖异字段 | AC-DATA-03 | **已修复并复验并入 main**（PR #38 `a18f9a8`）；同字段口径由 R4 裁定（§9、§12.3） |
| D-7 / O-2（P3）白板 AI 失败态无重试 / 占位 root 第二棵树 | AC-BRD-07 | **已修复并复验并入 main**（PR #47 `9662ded`，§10） |

其余通过项的核心证据：笔记 CRUD/搜索/模板/删除撤销与嵌套（NOTE-01/03）、自动保存与失败重试/重登/重启（NOTE-04）、16 类富文本节点持久化（NOTE-02 节点面）与 600 段长文档（NOTE-11）、缺口分析引用校验与无资料不调用模型（NOTE-07/AI-09）、由笔记生成闪卡/思维导图/测验并落库（NOTE-08）、Word/Markdown/纯文本/打印导出（NOTE-09 导出面、NOTE-10）、课程工作区全部官方视图（CRS-03）、白板工具/对象/相机/撤销重做/模板/AI 映射/PNG+PDF 导出/单用户状态（BRD-01 工具面、BRD-02..05、07 主路径、08、09、10）、两设备笔记与白板并发合并及行级字段级合并（DATA-03）。

> **D-1 复验（2026-12-24）**：PR #40（`acacec8`，修复 `7656f52`）修复 D-1 并经 @filter 复验成立（探针 D-1a..e FIXED、鉴权边界 55/55、回归守卫与 U-2 用例落盘），AC-NOTE-02 / AC-NOTE-11 / AC-BRD-06 转「通过」，AC-NOTE-09 仅余 D-2；计数由 16 / 8 变为 **19 / 5**。**D-4 复验**：PR #39 已修复 D-4 并经 @filter 复验通过（探针转 FIXED），AC-NOTE-07 / AC-AI-09 的入口限制解除、判定「通过」（原已计入通过，计数不变）；见 §2 与 §3 D-4。**D-5 复验**见 §8（AC-DATA-03 因同字段并发残余待口径仍记部分通过）。
>
> **R1 复验（2026-12-24）**：PR #44（DEV-73）按 DEV-68 R1 裁定补齐白板 `highlighter` 与 `line` 增量工具，经 @filter 复验通过（D-3 转 FIXED、`e2e-m3a` strict 137/137、§9），**AC-BRD-01 判定由「部分通过」改为「通过」**；计数由 19 / 5 变为 **20 通过 · 4 部分通过 · 0 失败 · 0 unknown**。D-3 已关闭（PR #44 已于 2026-12-24T13:40:43Z 合入 main @ `308f43b`）。
>
> **D-7 / O-2 复验（2026-12-24）**：PR #47（DEV-71）修复 D-7 与 O-2 并经 @filter 复验通过（D-7 探针 FIXED、AC-BRD-07 全组通过含 `roots=1` 与占位 root 消失、`starter-root` 单测 10/10、§10），**AC-BRD-07 判定由「部分通过」改为「通过」**；计数由 20 / 4 变为 **21 通过 · 3 部分通过 · 0 失败 · 0 unknown**。D-7 / O-2 已关闭（PR #47 待 Operator 合并，现 `9662ded` 已入 main）。
>
> **D-2 复验（2026-12-24）**：PR #49（DEV-70）修复 D-2 并经 @filter 复验成立（D-2 探针 FIXED、独立导入流程 25/25 PASS、全量集成树 `defects` 10/10 FIXED、`e2e-m3a` strict 139/139、§11），**AC-NOTE-09 按 DEV-68 R3b 口径由「部分通过」改为「通过」**（备注「导入口径见 R3b，Operator 已确认（DEV-70 评论 `01a2a853`）」）；计数由 21 / 3 变为 **22 通过 · 2 部分通过 · 0 失败 · 0 unknown**。D-2 已关闭（PR #49 已于 2026-12-24T14:12:20Z 合入 main @ `e9c1c06`）。
>
> **终验（2026-12-25，main `658ce19` + 本 PR）**：AC-NOTE-06 按 R2 口径转「通过」，AC-DATA-03 按 R4 口径转「通过」（§12），计数 **24 通过 · 0 部分通过 · 0 失败 · 0 unknown**；M3-A 门槛达成。

## 1. 验证环境与命令

### 终验（2026-12-25，main `658ce19` + 本 PR；Windows 11 · Node v24.22.2 · pnpm 10.18.1 · Chrome headless · fake provider）

```sh
pnpm install --frozen-lockfile
pnpm --filter @bilimind/web spa && pnpm --filter @bilimind/web build   # dist/main.cjs 4823 KB
pnpm typecheck                                                         # 6 包全部 Done
pnpm --filter @bilimind/web exec vitest run test/m3a-acceptance.test.ts   # 1 file · 13 passed (13)
TZ=UTC pnpm --filter @bilimind/web test                                # 7 files · 100 passed (100)
BILIMIND_E2E_STRICT=1 node apps/web/test/e2e-m3a.mjs                   # 146 PASS · 0 FAIL · 0 SKIP · exit 0
node apps/web/test/e2e-m3a-defects.mjs                                 # 10 FIXED · 0 DEFECT · exit 0
BILIMIND_E2E_STRICT=1 node apps/web/test/e2e-m1.mjs                    # 29 PASS · 0 FAIL · exit 0
BILIMIND_E2E_STRICT=1 node apps/web/test/e2e-m2a.mjs                   # 44 PASS · 0 FAIL · exit 0
BILIMIND_E2E_STRICT=1 node apps/web/test/e2e-m3b.mjs                   # 165 PASS · 0 FAIL · 0 XFAIL · exit 0
```

- 证据日志：`docs/qa/m3a-evidence/final-main/`（`api-m3a-run.txt`、`e2e-m3a-run.txt`、`defects-run.txt`、`e2e-m1-run.txt`、`e2e-m2a-run.txt`、`e2e-m3b-run.txt`）；R2 新增截图 `docs/qa/m3a-evidence/54-note-ai-r2-continue-rewrite.png`。逐条判据与观察见 §12。
- **时区说明（F-1）**：本机时区 Asia/Shanghai（UTC+8）。本地 00:07（本地日期 2026-12-25，UTC 日期仍为 2026-12-24）直接运行 `pnpm --filter @bilimind/web test` 时，`m3b-acceptance.test.ts` 的 2 条 planner 用例失败（98 passed / 2 failed）；`TZ=UTC` 下同一代码 20/20 通过、全量 100/100 通过；`e2e-m3a` / `e2e-m1` / `e2e-m2a` / `e2e-m3b` 均不受影响。属测试侧既有缺陷（DEV-54 文件），详见 §12.5。

### 历史命令（复验轮次）

```sh
# 复验合并态（main 0ed4e8d + PR #38 6dd30cc + 本 PR），2026-12-24
pnpm install --frozen-lockfile
pnpm typecheck                                  # 6 包全部 Done
pnpm --filter @bilimind/companion test          # 8 files · 220 passed（含 row-patch 6 个单测）
pnpm --filter @bilimind/web spa
pnpm --filter @bilimind/web build               # dist/main.cjs 4786 KB
pnpm --filter @bilimind/web test                # 6 files · 73 passed | 4 expected fail (77) · 64.07s
BILIMIND_E2E_STRICT=1 node apps/web/test/e2e-m3a.mjs    # 112 PASS · 0 FAIL · exit 0
node apps/web/test/e2e-m3a-defects.mjs          # 8 DEFECT（D-1a/b/c/d、D-2、D-3、D-4、D-7）· 2 FIXED（D-1e sanity、D-5）· exit 1（设计如此）
```

首轮基线（main `2dc00cd`，2026-12-24）：`pnpm --filter @bilimind/web test` 5 files · 58 passed | 1 expected fail（59）；`e2e-m3a` 111/111 PASS；`e2e-m3a-defects.mjs` 9 DEFECT + 1 FIXED（D-1e sanity）。复验合并态证据日志：`docs/qa/m3a-evidence/e2e-m3a-run.txt`、`docs/qa/m3a-evidence/defects/d5-recheck-defects-run.txt`。

- **浏览器 E2E** `apps/web/test/e2e-m3a.mjs`：启动真实 `apps/web/dist/main.cjs`（`--require` 重定向 shim 将 `api.deepseek.com` / `openrouter.ai` 指向本地 fake provider），Chromium 驱动桌面 1440×900、第二设备独立 context、手机 390×844、平板 768×1024；截图 42 张写入 `docs/qa/m3a-evidence/`。**strict 模式下 SKIP 即失败（exit 1）**，本次 strict 实跑 exit 0（112/112）。
- **API 级回归** `apps/web/test/m3a-acceptance.test.ts`：通过 `createWebHost`（真实 web host + SQLite + 鉴权 + 路由）与 fake provider，**8 通过**（D-1 复验后 **9 通过**，新增 D-1 文件链接与 cookie 边界用例）。首轮为 7 通过 + 1 个 `it.fails`（D-5 回归守卫）；复验已改为普通用例并覆盖 SPA 实际发送的字段级 payload（payload 取自 SPA 的 `editFields`，见 §8）。
- **缺陷复现** `apps/web/test/e2e-m3a-defects.mjs`：10 个探针（9 个缺陷断言 + 1 个「文件字节仍在服务端」sanity），D-5 复验合并态 **8 个 DEFECT**（D-1a/b/c/d、D-2、D-3、D-4、D-7）+ 2 个 FIXED（D-1e sanity、D-5）；D-4 复验树 **8 个 DEFECT** + 2 个 FIXED（D-1e、D-4）（见下条）。**D-1 集成验证树（+PR #40 `acacec8` +PR #38 +PR #39）：7 FIXED（D-1a/b/c/d/e、D-4、D-5）+ 3 DEFECT（D-2、D-3、D-7）。** 探针缺陷修复即转 PASS；**未接入 CI**，仅作复现与回归证据。
- **文件选择器说明**：E2E 在 document 上给 `<input type=file>` 加 shim（免原生对话框，改用 `setInputFiles` 驱动同一 `change` 处理器），不改变被测上传/插入代码路径。
- **未执行**：真实 Operator provider key 的实网调用（无 key，按 issue 口径用 fake provider 验证链路）；真机 iOS/Android 浏览器；Docker/HTTPS（M1 起即 unknown）；`ci.yml` 未改动，`e2e-m3a` 尚未接入 `web smoke`（见 §7）。
- **D-4 复验（本地合并树 = 本分支 + `origin/agent/palette/dev-69-gap-entry-topic-notes` `4c8cca6`，与 main `2da04be` 同基）**：`node apps/web/test/e2e-m3a-defects.mjs` → `FIXED D-4 … buttons=2 apiStatus=200 reason=null compared="Your notes, compared with Reading: memory."`（其余不变：8 DEFECT + FIXED D-1e）；`BILIMIND_E2E_STRICT=1 node apps/web/test/e2e-m3a.mjs` → 111 PASS / 0 FAIL / exit 0；`pnpm --filter @bilimind/web test` → 6 files · 71 passed | 6 expected fail；`pnpm --filter @bilimind/companion test` → 8 files · 219 passed（含 `gap-entry.test.ts` 5 例）。`exported/` 与探针文件均未改动。

### D-1 复验（2026-12-24，`verify/dev-66-integration` = 本 PR `53318a8` + PR #40 `acacec8` + PR #38 `2079429` + PR #39 `76fb997`；main 基 `d753621`）

```sh
pnpm --filter @bilimind/web spa && pnpm --filter @bilimind/web build   # dist/main.cjs 4796 KB
pnpm --filter @bilimind/web test                # 7 files · 90 passed | 1 expected fail (91) · 69.46s
pnpm --filter @bilimind/companion test          # 9 files · 229 passed (229) · 58.57s
pnpm --filter @bilimind/web typecheck           # exit 0
node apps/web/test/e2e-m3a-defects.mjs          # 7 FIXED（D-1a/b/c/d/e、D-4、D-5）· 3 DEFECT（D-2、D-3、D-7）· exit 1（设计如此）
BILIMIND_E2E_STRICT=1 node apps/web/test/e2e-m3a.mjs   # 112 PASS · 0 FAIL · exit 0（M3A_EVIDENCE_DIR 指向临时目录）
node apps/web/test/e2e-m3a-u2.mjs               # U-2：11 项全 PASS · exit 0
```

- **e2e-m3a-defects 实跑输出**：`FIXED D-1a`（`file_url=http://127.0.0.1:<port>/api/companion-files/<id>`）、`FIXED D-1b`（`open`/`download` 同源）、`FIXED D-1c`（`complete=true, naturalWidth=120`，`src` 同源）、`FIXED D-1d`（文件块 `href` 同源）、`FIXED D-1e`；集成树含 PR #38/#39，故 `D-4`、`D-5` 亦 FIXED；`D-2/D-3/D-7` 仍 DEFECT。**隔离复验**（PR #40 `7656f52` + 本 PR `36d8b42`，未含 PR #38/#39）：D-1a..e FIXED、其余 5 个 DEFECT。
- **鉴权边界独立探针（55 项全部 PASS；脚本对 built `dist/main.cjs` 直接起 host 验证）**：无凭据访问两个文件路由 401；会话 cookie（含混合 cookie 头）GET/HEAD `/api/companion-files/:id` 与 `/api/attachments/:uuid/file` 200 且字节一致；Bearer GET/HEAD 仍 200；未知/空/畸形/不可解码 cookie 401；无效 Bearer + 有效 cookie 401（不回退）；cookie 访问 10 个非文件 GET 路由（`/auth/me`、`/companion/bootstrap`、`/companion/items`、`/companion/items/:id`、`/companion/changes`、`/credentials`、`/companion/today`、`/courses`、`/nodes/:id`、`/logs`，Bearer 对照 200）全部 401；cookie 写请求（POST/PATCH/DELETE/PUT 含上传、文档、logout、以及对两个文件路径本身的写方法，共 13 项）全部 401；近似路径（`/companion-files/:id/extra`、`/attachments/:uuid/file/extra`、`/attachments/:uuid`、`/companion-files/`）401；过期会话（改写 `sessions.expires_at`）cookie 与 Bearer 均 401 且其他会话仍 200；吊销会话（logout）cookie 与 Bearer 均 401。
- **回归守卫**：PR #40 在 `apps/web/test/host.test.ts`（origin、可信代理解析、cookie 范围与吊销）与 `apps/companion/test/api.test.ts`（文件/附件链接 origin）落盘；本分支 `apps/web/test/m3a-acceptance.test.ts` 新增「builds file links on the instance origin and accepts the session cookie only on GET/HEAD file routes」（含过期/吊销/写请求边界；`m3a-acceptance.test.ts` 9/9 通过）。**注意**：该用例依赖 PR #40 修复，PR #40 合入前 PR #30 套件为红。
- **观察（测试框架，非产品缺陷）**：`e2e-m3a.mjs` 的 `restartHost()` 每次绑定新本机端口；文档内 image/file 块的 fallback `src` 仍是插入时的 origin，页面重开后首帧会先请求旧本机端口再切到新 `file_url`，导致零外联检查误报。已把本次运行起过的本机 origin 记入 `ownOrigins`（其它主机仍判失败），strict 重跑 112 PASS · exit 0。真实部署 origin 不变时无影响。

### R1 复验（2026-12-24，`verify/dev-73` = main `51b0ab1` + PR #44 `1f5ac03` + PR #38 `6dd30cc` + PR #39 `4c8cca6` + 本 PR 扩展 `e2e-m3a.mjs`；未含 PR #40）

```sh
pnpm --filter @bilimind/web spa && pnpm --filter @bilimind/web build   # dist/main.cjs 4793 KB
BILIMIND_E2E_STRICT=1 node apps/web/test/e2e-m3a.mjs   # 137 PASS · 0 FAIL · exit 0（M3A_EVIDENCE_DIR 指向临时目录）
node apps/web/test/e2e-m3a-defects.mjs                 # 4 FIXED（D-1e、D-3、D-4、D-5）· 6 DEFECT（D-1a/b/c/d、D-2、D-7；本树未含 PR #40）· exit 1（设计如此）
pnpm typecheck                                          # 6 包全部 Done
pnpm --filter @bilimind/companion test                  # 9 files · 227 passed
pnpm --filter @bilimind/web test                        # 7 files · 86 passed | 1 expected fail（87）
```

- 日志：`docs/qa/m3a-evidence/dev-73/e2e-m3a-run.txt`、`docs/qa/m3a-evidence/dev-73/defects-run.txt`；新增截图 98–100；逐条判据见 §9。
- 依赖隔离跑（早一轮脚本：main `51b0ab1` + PR #44 + 本 PR，无 PR #38/#39）：135 PASS / 1 FAIL，唯一 FAIL 为依赖 PR #38 的 AC-DATA-03 行级检查（`subject_id=true pinned=false`）；该轮 23 项 R1 检查 0 失败，随后新增的 1280×800 与旧文档 2 项在验证树上 PASS。PR #30 的依赖顺序见 §7。
- PR #44 本身：验证提交 `1f5ac03` 的 `git diff --name-status origin/main...1f5ac03` 14 个文件全部新增且全部在 `apps/companion/overlay/`；`git diff origin/main -- apps/companion/exported` 为空；现 head `459ba4d`（= `1f5ac03` + main `d753621` 合并）中上述 overlay 文件与 `1f5ac03` 的 diff 为空，CI 4/4 SUCCESS 于 `459ba4d`（读取，未等待）。复验后 head 前进至 `aa2872e`（= `459ba4d` + 合入 main `bd13968`），2026-12-24T13:40:43Z squash 合入 main @ `308f43b`（父 `bd13968`；14 文件 +3149，全部在 `apps/companion/overlay/`，`exported/` 0 改动；`308f43b` 的树与 `aa2872e` 一致；与 `459ba4d` 的 14 个 overlay 文件逐字节一致）。

### D-7 / O-2 复验（2026-12-24，PR #47 `b35cf6f`，基 main `51b0ab1`）

```sh
pnpm install --frozen-lockfile
pnpm --filter @bilimind/companion test          # 8 files · 226 passed（含 starter-root.test.ts 10 例）
pnpm --filter @bilimind/companion typecheck     # exit 0
pnpm --filter @bilimind/web spa && pnpm --filter @bilimind/web build   # dist/main.cjs 4788 KB
pnpm --filter @bilimind/web typecheck           # exit 0
node apps/web/test/e2e-m3a-defects.mjs          # FIXED D-7（errorSeen=true retryButtons=1）· 8 DEFECT（D-1a/b/c/d、D-2、D-3、D-4、D-5）· 2 FIXED（D-1e、D-7）· exit 1（设计如此）
BILIMIND_E2E_STRICT=1 node apps/web/test/e2e-m3a.mjs   # 112 PASS · 1 FAIL（113 项）· exit 1；唯一 FAIL 为 AC-DATA-03 旧行 PATCH 检查（依赖 DEV-67 / PR #38，不属 DEV-71）
```

**说明**：本轮在本 PR 的 `5c3d6fc`（R1 的 25 项扩展之前）e2e 脚本上实跑：原样脚本得 **111 PASS · 1 FAIL（112 项）**；随后本 PR 为 D-7 / O-2 收紧/新增两条 AC-BRD-07 检查（§10.3），重跑得 **112 PASS · 1 FAIL（113 项）**。经 rebase 后 PR #30 的 `e2e-m3a.mjs` 为 137 + 1 = **138 项**（R1 的 25 项检查依赖 PR #44，D-7 / O-2 的检查依赖 PR #47，各自合入前对应检查为红，见 §7.1；D-2 复验再增 1 项至 139，见 §11）。另用一次性浏览器探针（`verify/dev71/focused-retry-o2-probe.txt`）6/6 通过。完整输出与截图见 `docs/qa/m3a-evidence/verify/dev71/`。

- **D-7 探针实跑输出**：`FIXED D-7 a failed board AI call offers a retry control in the same popover  errorSeen=true retryButtons=1`（其余探针：D-1a/b/c/d、D-2、D-3、D-4、D-5 仍 DEFECT——分别为 PR #40 / #39 / #38、DEV-70、DEV-73 的修复范围，不在 PR #47 分支基线；D-1e 保持 FIXED）。
- **e2e-m3a 白板 AI 用例实跑输出**：`PASS AC-BRD-07 the board AI writes the course map as editable mind nodes and saves them  mind=8 mapCalls=1 texts=Learning how to learn|… roots=1`（占位 root `Biology map` 不在节点列表）；`PASS AC-BRD-07 a failed board AI call states the reason`；`PASS AC-BRD-07 Try again in the failed popover maps the topics in place and keeps one tree  retryButtons=1 retried=true roots=1`；`PASS AC-BRD-07 retrying after the failure maps the topics`。
- **AC-DATA-03 单列（不计入本单）**：`FAIL AC-DATA-03 a stale device's row-menu move keeps the pin the other device just set  subject_id=true pinned=false` —— 属 DEV-67 / PR #38 的范围；PR #47 分支基 `51b0ab1` 未含 PR #38，故该检查为红；PR #47 未改 SPA 行更新路径。
- **PR #47 单测与类型检查**：`apps/companion/test/starter-root.test.ts` **10/10 通过**（占位 root 识别 / 替换 / 单步撤销 / 重命名后仍识别 / 被编辑或加分支不替换 / 旧文档结构识别 / seeded 与模板不误判）；`pnpm --filter @bilimind/companion test` **8 files · 226 passed**；companion 与 web typecheck 均 exit 0。

### D-2 复验（2026-12-24，`verify/d-2` = PR #49 `f421ef5` + 本 PR `5c3d6fc`；全量集成树 `verify/d-2-integrated` = 本 PR `937a789` + 本次提交 + PR #49 + #40 + #38 + #39 + #44 + #47）

```sh
# 隔离树：PR #49 f421ef5 上本地构建（dist/main.cjs 4813 KB）
pnpm --filter @bilimind/web spa && pnpm --filter @bilimind/web build
node apps/web/test/e2e-m3a-defects.mjs          # D-2 FIXED；其余不变：8 DEFECT（D-1a/b/c/d、D-3、D-4、D-5、D-7）· 2 FIXED（D-1e、D-2）· exit 1（设计如此）

# 全量集成树（合并上述 7 个 PR/分支；dist/main.cjs 4816 KB）
pnpm --filter @bilimind/companion test          # 11 files · 246 passed（含 notion-import 7 例、row-patch 6 例、gap-entry 5 例、starter-root 10 例）
pnpm --filter @bilimind/web test                # 7 files · 90 passed | 1 expected fail (91)
pnpm --filter @bilimind/companion typecheck     # exit 0
pnpm --filter @bilimind/web typecheck           # exit 0
node apps/web/test/e2e-m3a-defects.mjs          # 10 FIXED · 0 DEFECT · exit 0（全部探针）
BILIMIND_E2E_STRICT=1 node apps/web/test/e2e-m3a.mjs   # 139 PASS · 0 FAIL · exit 0（138 项 + 本次新增 D-2 入口检查 1 项）
```

- 日志与截图：`docs/qa/m3a-evidence/verify/d2/`（`d2-isolated-defects-run.txt`、`d2-integrated-defects-run.txt`、`verify-run.txt`、`e2e-m3a-run.txt`、`D-2-from-notion-404.png`（现为真实导入页）、`d2-notion-page.png`、`d2-import-result.png`、`d2-imported-page.png`、`d2-today-import-signal.png`、`d2-course-notion-prefill.png`、`d2-course-import-result.png`）。逐条判据见 §11。
- **依赖隔离跑（PR #49 单独，不含 PR #40/#38/#39）**：D-2 转 FIXED；D-1a/b/c/d、D-3、D-4、D-5、D-7 均保持 DEFECT（符合“其余探针原状”的预期），D-1e 保持 FIXED；共 8 DEFECT + 2 FIXED。
- **回归守卫**：本次在本 PR 的 `e2e-m3a.mjs` 的 AC-NOTE-09 段新增 1 项检查 `AC-NOTE-09 Notes "From Notion" opens the real import screen, not the not-found fallback`（跟进 Notes `New note → From Notion`，要求 `/app/notion`、`Bring in your Notion` 标题、`Choose the .zip` 按钮存在、页面选择器门 `#notion-pick` 不存在、无 `Nothing here.`）；PR #49 侧守卫为 `apps/companion/test/notion-import.test.ts` 7 例（zip → 页面/嵌套/转义、作业表 → pending signal 与 apply、My notes/课程归档、重复导入幂等、Obsidian vault、非法输入 422、picker 路由 503）。该 e2e 检查依赖 PR #49（已合入 main @ `e9c1c06`）；在 PR #49 合入前为红（见 §7.1）。

## 2. 24 条 AC 判定矩阵

证据约定：`e2e-m3a` = `apps/web/test/e2e-m3a.mjs`（括号内为 PASS 检查名缩写，**终验全量 146 项** = 既有 112 项 + R1 扩展 25 项 + D-7 / O-2 新增 1 项 + D-2 入口检查 1 项 + R2 新增 7 项，见证据索引；历史轮次 111/112/113/137/139 见 §8/§9/§10/§11/§12）；`api-m3a` = `apps/web/test/m3a-acceptance.test.ts`（终验 13 个用例）；`defects` = `apps/web/test/e2e-m3a-defects.mjs`（探针编号，终验 10/10 FIXED）；`u2` = `apps/web/test/e2e-m3a-u2.mjs`（U-2 检查）；截图位于 `docs/qa/m3a-evidence/`。

| AC | 优先级 | 判定 | 证据 | 备注 |
|---|---|---|---|---|
| AC-NOTE-01 | P0 | 通过（归档口径见 R3a / O-3） | `e2e-m3a`（notes home groups…；sidebar note search filters…；no match；renaming updates row；moving to course；pinning persists；page added inside is nested；delete offers Undo / Undo keeps；deleted note removed…）；`api-m3a`「notes and boards: create, file, nest, pin, filter, delete and tombstones persist across a restart」；截图 01–06 | 列表/分组（Recent、Pinned、My notes、课程文件夹）/搜索（含空态）/新建/编辑/删除+Undo/移动到课程/置顶/嵌套全部生效并在刷新与服务重启后保留；**官方笔记无独立“归档”状态**（归档语义落在归入课程/移动与 My notes，见 O-3） |
| AC-NOTE-02 | P0 | 通过（D-1 已修复复验） | `e2e-m3a`（link applied…；Make a card…；every official block type is stored… missing=；all inserted blocks render again… dom 16/16 全有）；`defects` D-1c/D-1d **FIXED**（D-1 复验）；`api-m3a`「builds file links on the instance origin…」；截图 10、11、verify/d1/D-1-note-image-file-broken | 16 类节点逐项插入、保存、重开保持：paragraph、heading、bulletList、orderedList、taskList、blockquote、callout、card（含 cards 行）、question、codeBlock、blockMath（KaTeX E=mc²）、image、fileBlock、pageLink、mention、table、link mark；cite 由 NOTE-07 缺口添加验证。D-1 修复复验（PR #40 `acacec8`）：图片节点在 Web 端正常渲染（naturalWidth=120），附件节点下载链接与实例同源并可下载（§3 D-1） |
| AC-NOTE-03 | P0 | 通过 | `e2e-m3a`（Lecture notes template seeded；Blank page autosaves；an AI-drafted note is saved as a new page）；`api-m3a` chat「create_page」action；截图 03、04、53 | 四条路径：笔记模板（Lecture notes 等模板 → 真实 seeded 页面）、空白页面手动编辑、从资料/AI 生成笔记（assistant 读取当前页 + 聊天 `create_page` → 「Save note」落为新页面且可编辑保存）。**符合 R2 口径**：AI 生成落新页面，不要求原地写入当前笔记或编辑器内 Undo（DEV-68 R2）；带附件资料直接生成页面的链路沿用 M2 已验证的聊天 grounding 路径，本包未单独重跑 |
| AC-NOTE-04 | P0 | 通过 | `e2e-m3a`（autosaves without Save；failed save shows visible warning；retried edit lands and returns Saved；full note still there after reload；identical after signing in again；survives a restart of the self-hosted service）；截图 20、21 | 拦截 `POST /items/:id/updates` 模拟保存失败：状态显示 "Offline, kept on this device"（`notes.offlineKept`），恢复后自动重试成功；刷新、新设备重登、关闭并重启 host（同一数据目录）后内容完整 |
| AC-NOTE-05 | P0 | 通过 | `e2e-m3a`（topic mention offered and inserted；Page block creates nested page and links to it；topic mention navigates to its topic；PageLink opens nested page；deleted target note still opens；official missing state「This page isn't here」）；截图 30 | 关联课程/主题（`@` 提及，9 个候选含 deadline/topic/date）、嵌套页面（Page block + PageLink 打开）；删除被引用页面后父页可正常打开，不崩溃，点击链接进入官方缺失态。**子项**：删除 topic/deadline 后的 mention 回退为静态 chip 走代码对照（`Mention.vue`），未单独浏览器执行 |
| AC-NOTE-06 | P0 | **通过**（R2 口径） | `e2e-m3a`（assistant offers flashcards → 4 cards；mind map whiteboard；quiz；AI-drafted note saved、contains model words、editable and saves；**R2 新增 7 项**：Continue writing → continuation page saved / reopens / edits save；Rewrite → model called → page saved / reopens；Ask again re-runs the model，终验实跑 146/146）；`api-m3a` chat actions（create_page / create_cards / create_board / quiz）；截图 50–54 | 经自配 fake provider 真实调用：生成（「Save note」→ 新页面）、补全（「Continue writing」→ 新页面可重开/编辑）、改写（自由指令 → 新页面可重开/编辑）、局部操作（Make a card、缺口 Add callout；选区 BubbleBar Ask 入口见 `BubbleBar.vue:61-65`，未单独浏览器执行）、再生成（「Ask again」重新调用模型，`rewriteCalls=2`）。**R2 口径（DEV-68 §2.5）**：结果落盘为独立对象、可编辑、可再次生成，不要求编辑器内原地改写/补全或对原笔记正文的 AI Undo；逐条核对见 §12.2 |
| AC-NOTE-07 | P0 | 通过 | `e2e-m3a`（gap with source；fabricated gap discarded；Add inserts callout with citation；callout+source survive reload；no material says so and no model call）；`api-m3a`「gaps compares notes with the class material…」；`defects` D-4（FIXED，PR #39 复验）；截图 40–42 | 有效缺口带真实引用（`photosynthesis.md · in the reading, not in your notes`），编造引用的缺口与“已在笔记中”的缺口被服务端丢弃；点击 Add 插入带 Cite chip 的 callout 并跨刷新保留；无资料时明确说明且不调用模型（provider 请求数不变）。**入口**：课节笔记（`session_id`）与带可对照资料的课程主题笔记均可见「What did I miss?」（D-4 已由 PR #39 修复并复验转 FIXED）；无资料的课程主题笔记不显示入口（`buttons=0`），API 返回 `reason=no-material` 且不调用模型 |
| AC-NOTE-08 | P0 | 通过 | `e2e-m3a`（flashcards → 4 card rows due now；Make whiteboard creates real board；mind board 5 editable mind nodes；quiz renders/answerable；server saved score `{got:3,total:3}`；keeps marks after reload）；`api-m3a` chat actions；截图 50–52 | 从笔记：闪卡（4 张进入复习队列、due now，subject=当前课程）、思维导图（白板 5 个 mind 节点可编辑）、测验（3 题渲染、作答、得分 3/3 持久化在服务端消息并在重开线程后恢复）、复习内容（cards 进入 due）。 |
| AC-NOTE-09 | P0 | 通过（导入口径见 R3b，Operator 已确认） | `e2e-m3a`（menu offers Word/Markdown/plain text/print；docx opens and carries page text；md/txt match；print dialog gets page alone；**D-2 复验新增**：Notes "From Notion" opens the real import screen, not the not-found fallback）；`api-m3a` uploads readable/refuse html；`defects` D-2 **FIXED**、D-1b **FIXED**（D-2 / D-1 复验）；截图 60、`verify/d2/*`、defects/D-2-from-notion-404（复验后为真实导入页） | **导出全部通过**：docx（解压 `word/document.xml` 校验正文与标题，9.6 KB）、Markdown、纯文本、打印/存 PDF（打印根 `.pg-printroot` 含页面正文与标题）。**导入面**：Markdown/Word/图片上传成功并作为附件项保存（HTML/SVG 按安全策略 422 明确拒绝并给原因）；附件打开/下载链接已同源可用（D-1 修复复验）；**「From Notion」现为真实导入页（PR #49 `f421ef5`，D-2 已修复复验，已合入 main @ `e9c1c06`）**：导出 zip 门把 `.md` 导入为真实页面（含嵌套子页、Markdown 渲染、原始 HTML 转义）、作业 CSV 成为 Today 上待确认的 deadline signal（确认前不进日历，My notes 导入可「Add to a course」）、课程 `+ New → From Notion…` 带 `?subject=` 归档到课程、重复导入幂等；页面选择器门按官方条件在未配置 Notion app 时隐藏，`/connect`、`/pages` 返回 503 明示未配置；附件不在导入结果内，不依赖 D-1；无 Word/HTML→可编辑页面的转换（官方 exported 亦无该转换；口径见 R3b / §11） |
| AC-NOTE-10 | P1 | 通过 | `e2e-m3a`（phone menu offers downloads+print；phone Download as Markdown；phone Print triggers print flow）；截图 61 | 390×844 手机视口下 `…` 打开底部 sheet，Word/Markdown/纯文本/打印均存在；Markdown 下载成功；打印触发打印流程且页面已单独排版，无点击无反应 |
| AC-NOTE-11 | P0 | 通过（D-1 修复复验；U-2 已补测） | `e2e-m3a`（uploaded image/file become items + blocks；600-paragraph note opens/scrolls/edits/reopens：open=983ms，600 段，无丢失）；`defects` D-1c/D-1d **FIXED**（D-1 复验）；`u2` `e2e-m3a-u2.mjs`（粘贴链接/剪贴板图片/拖图片到页面/拖文件到窗口/拖链接，11 项全 PASS）；截图 12、verify/u2/* | 长文档：600 段 ~66k 字符 Yjs 文档 983ms 打开、可滚动、尾部追加后保存并重开完整；图片/文件经 slash 菜单上传入页；链接经 BubbleBar 施加。D-1 修复后图片/文件渲染与下载正常；粘贴/拖拽子项见 §5 U-2（粘贴 URL→链接；剪贴板图片→内嵌 image 块并保存；拖文件入页/窗口→存入 My notes 并可重开；拖链接→anchor 并保存） |
| AC-BRD-01 | P0 | **通过**（R1 裁定补齐；PR #44 已合入 main） | `e2e-m3a` 既有（toolbar exposes official tools；shape tool offers box/circle/diamond；every tool produced real object or stroke kinds=sticky,shape,connector,text,frame,mind,page,image strokes=2 erased=1；eraser tombstones ink）+ **R1 新增 25 项**（desktop 1440/1280 工具条 13 项与官方 11 项标签/快捷键/相对顺序；highlighter 半透明像素 α=87/0.34、宽笔 18px≈2.57× Pen Marker、Undo/Redo、Eraser tombstone、点选/框选/移动/刷新恢复、重登/重启、PNG/PDF 导出；line 空白直线无箭头 vs Arrow 箭头像素、对象两端吸附与跟随移动、复制/删除/Undo/Redo、刷新/重启/导出；手机 More 两项可用；旧白板文档兼容）；`defects` D-3（FIXED）；截图 80、98、99、100、defects/D-3-board-tools | 既有 10 个官方白板工具行为不变，另含 `ai` 入口；按 DEV-68 R1 补齐 `[data-tool=highlighter]`（#ffd447、α0.34、固定 18px，走 `strokes` 层，可选 `Stroke.highlight`）与 `[data-tool=line]`（无箭头 connector，可选 `ConnectorObj.noArrow`）；官方 11 工具标签/快捷键/相对顺序不变、手机底栏仍官方 5 项（新工具在 More）、i18n 7 locale、`exported/` 0 改动、0 外呼、旧文档无迁移；**PR #44 已合入 main @ `308f43b`（2026-12-24T13:40:43Z），已生效**（§9） |
| AC-BRD-02 | P0 | 通过 | `e2e-m3a`（select+selection bar；drag moves x 40→100；resize 100x80→160x140；duplicate 9→10；Delete removes；edit text；colour change；Shift-click multi-select + batch Delete one undoable step 9→6→9，含被连带删除的 attached connector 与 undo 恢复）；截图 81 | 选择/移动/复制/删除/手柄缩放/双击编辑文本/换色/Shift 多选与批量操作（SelectionBar：单 sticky 出颜色，多选出批量删除；附着连接线随对象删除并整体撤销）全部生效并落库 |
| AC-BRD-03 | P0 | 通过 | `e2e-m3a`（space-drag pans 367px 417.5px → 447px 467.5px；zoom 100%→125%；minimap click moves view；objects never move or lose）；截图 82 | 空格拖拽平移、缩放按钮/滚轮（`.pct` 变化）、小地图点击定位、Show all 复位；相机变换前后对象位置/尺寸逐字段一致，无丢失 |
| AC-BRD-04 | P0 | 通过 | `e2e-m3a`（undo/redo 9→10→9(2u)→10(1r)；saved state before/after reload 由 AC-BRD-08 校验） | 连续编辑（新建便签+编辑文本）多次 Undo 正确回退对象数，Redo 恢复；UndoManager 按 `captureTimeout` 合并步骤行为与官方一致；刷新后为已保存状态 |
| AC-BRD-05 | P0 | 通过 | `e2e-m3a`（Mind map start → root；Concept map → linked shapes ≥4；Whiteboard menu lists Mind map/Concept map/Revision map/Kanban；Kanban → 3 frames + stickies）；截图 84 | 模板来自官方入口：Notes 首页 tile（Mind map、Concept map）、`New note → Whiteboard` 子模板（含 Revision map、Kanban，菜单文案齐备）；Mind map/Concept map/Kanban 实际生成并持久化，可继续编辑（添加 sticky 等）。**子项**：Revision map 仅验证菜单存在并由同一 `buildBoard('revision')` 通道，未单独打开断言 |
| AC-BRD-06 | P0 | 通过（D-1 已修复复验） | `e2e-m3a`（board image stored in document with data:image/png + item_id；mind map tool；page card picker；reload doc equality）；`defects` D-1a/b/d **FIXED**（D-1 复验）；截图 80、83 | 思维导图工具+AI 映射、PagePicker 页面卡、图片上传（真实 PNG 转为 data URL 存 doc 并关联 item_id，重开后文档与画面一致）；D-1 修复复验：上传产生的图片 item 预览/下载链接与实例同源（D-1a/b/d FIXED） |
| AC-BRD-07 | P0 | **通过**（D-7 / O-2 已修复复验） | `e2e-m3a`（AI map: mind=8 mapCalls=1 roots=1，含 Working memory limits，丢弃 Invented branch 与回显标题，root=Learning how to learn，占位 root `Biology map` 已消失；failed call states reason；Try again in the failed popover maps the topics in place and keeps one tree；retrying after failure maps）；`api-m3a`「board map lays out the course topics…」；`defects` D-7 **FIXED**（D-7 复验）；截图 85–86、88、`verify/dev71/*` | 白板 AI「Map the topics」经 fake provider 真实调用：把课程主题写为可编辑 mind 节点（引用必须逐字命中资料，编造/回显被丢弃），保存到 doc；对话侧 `create_board` 在 NOTE-08 验证。**D-7 已修复（PR #47 `b35cf6f`）**：失败态保留原因（`role="alert"`）并在同一 popover 内提供 `Try again`（`data-act="retry-map"`，复用同一 `map(scope)`，焦点落到重试按钮）；独立探针点击重试成功且 `mapCalls=1`。**O-2 已修复（同一 PR）**：占位 root 在首次映射时被替换为课程 root，`roots=1`、占位文本消失、`starter_root` 标记清除；再次失败/重试仍一棵树。详见 §10 |
| AC-BRD-08 | P0 | 通过 | `e2e-m3a`（board doc 对象/位置/尺寸/颜色/笔迹 reload 前后逐项一致）；`api-m3a`「page documents merge … compact … survive a restart」（同一 `/items/:id/doc` 通道，覆盖服务重启）；平板新 context 重登打开同一白板（viewports）；截图 83 | 刷新：对象数、strokes 数、指定 sticky 的 x/y/w/h/color/text 完全一致（含 ink 与 data URL 图片）；新设备 context 重登打开同一白板；服务重启持久化由 API 级文档用例与 NOTE-04 的 host 重启用例覆盖 |
| AC-BRD-09 | P0 | 通过 | `e2e-m3a`（board menu PNG/PDF；PNG 真头 `89 50` 97853B；PDF `%PDF-` 63863B；board opened from a page filed as its whiteboard `parent_id`）；截图 87 | PNG/PDF 为客户端按白板 primitives 重绘（真实文件头与体积，全量白板内容）；页面「Whiteboard」按钮创建/打开挂在页面下的白板并可从 Items 查询到；课程 Notes 视图与 BoardTab 中打开白板（CRS-03）。**子项**：白板侧「Turn this board into notes」快捷动作未单独执行（与已验证的 note→mind map / save note 同一动作链路，见 U-4） |
| AC-BRD-10 | P0 | 通过 | `e2e-m3a`（avatars=O；no invite/members UI：top bar 仅 `O · Present · Share`）；API 层 `presence.ts` 本地单人实现；截图 80–87 | 单人状态：头像栈仅 1 个真实本人（Operator，`O`），无伪造成员/光标（`.board-cursor` 0）；无邀请/成员管理 UI；Share 仅复制链接；工具、模板、入口完整（荧光笔/直线已按 R1 补齐，见 AC-BRD-01） |
| AC-CRS-03 | P0 | 通过 | `e2e-m3a`（官方视图 Path/Grades/Notes/Materials/Practice；Path 打开课时 tab 并 Mark complete → 1 of 6 lessons done；Grades 读 85/30%；Notes 新建页面并写入保存、新建白板并在工作区打开；刷新后 Notes 列表含页面与白板；Materials 通过课程 + New 上传并刷新保留；Practice 反映真实 due=9；文档 tabs 打开/切回 home）；截图 70–75 | 官方课程页实际结构：固定 home tab + 打开的文档 tab（lesson/note/board），home 内视图 Path/Grades/Notes/Materials/Practice（Grades 仅在课程有成绩/权重时出现，已验证）。每个视图切换正常、读真实数据、写路径落库并在刷新后保留；白板在 Notes 视图下作为 Board 文档 tab 打开。**口径**：无独立的“内容/成绩/日历”水平标签条，按「以官方课程页实际标签为准」判定通过 |
| AC-AI-09 | P0 | 通过 | `e2e-m3a` AC-NOTE-07 组（引用带真实资料、编造引用丢弃、无资料明说且不调用模型）；`api-m3a` gaps 用例（prompt 含 `THE STUDENT'S NOTES`、`[E1 · photosynthesis.md]` 与原文）；`defects` D-4（FIXED，PR #39 复验）；截图 40–42 | 与 NOTE-07 同源：输出带可定位引用（file 项 `item_id` + 标签 `photosynthesis.md`），无足够资料时 `no-material` 且不调用模型、不编造；UI 入口同 AC-NOTE-07（D-4 已修复并复验）：带资料主题笔记可见页面按钮与 AI 面板「What did I miss?」快捷建议（prompt 形如 `What did I miss from <topic>? Compare my notes with the class materials.`），无资料主题笔记两者均不出现 |
| AC-DATA-03 | P0 | **通过**（R4 口径，Operator 已接受） | `e2e-m3a`（两设备并发编辑同一笔记：Alpha/Beta 均保留、两设备刷新一致、无重复笔记；同一白板并发：两 sticky 均存活、两设备刷新恢复；stale device's row-menu move keeps the pin the other device just set；终验 146/146 实跑）；`api-m3a`「page documents merge two devices' Yjs updates without loss…」「two devices: field-level PATCHes merge…」「DATA-03 guard: a concurrent pin on device A is kept…」+ **终验新增 4 条**「R4-3 same field…」「R4-4 delete vs stale edit…」「R4-5 card order…」「R4-6 lesson time…」（13/13 通过）；`defects` D-5 **FIXED**；截图 90–93、defects/D-5-fixed-row-merge | **§9.7 判据 1–6 全部满足（逐条见 §12.3）**：1 文档面 Yjs CRDT，两设备并发零丢失、无分裂副本、刷新一致；2 行面不同字段字段级合并（`editFields`；A 置顶 + B 旧行移动 → `{subject_id=课程, pinned=true}`，D-5 已修）；3 行面同字段到达序后写胜：单行无副本、字段为后到写入值、两设备刷新/同步一致（`R4-3`）；4 删除胜出：旧副本 PATCH 404 → POST 409 `This was deleted.`，tombstone 不复活、重启后仍成立（`R4-4`）；5 卡片时间序：旧复习不覆盖新复习、同 id 重放幂等（`R4-5`）；6 课时时长两设备累加（`R4-6`）。策略口径见 `docs/product/m3a-ac-rulings.md` §9（R4，DEV-76）；D-5 探针保持 FIXED（未绕过断言） |

**计数（终验，main `658ce19` + 本 PR）**：**通过 24 · 部分通过 0 · 失败 0 · unknown 0**（24 条）。`部分通过` = 主路径或全部子项有缺陷阻断，不能计为通过。终验两条收敛依据：AC-NOTE-06 按 DEV-68 R2 口径（`docs/product/m3a-ac-rulings.md` §2.5 逐条核对见 §12.2）；AC-DATA-03 按 DEV-76 R4 口径（§9.7 判据 1–6 逐条核对见 §12.3，Operator 已接受，裁定已合入 main @ `9343d11`）。此前转通过项：AC-NOTE-09 依 R3b 与 §11 复验（PR #49 已合入 main `e9c1c06`）；AC-BRD-01 依 R1 与 §9 复验（PR #44 已合入 main `308f43b`）；AC-BRD-07 依 §10 复验（PR #47 已合入 main `9662ded`）。

## 3. 缺陷清单（不修根因；复现与证据）

> 复现脚本：`node apps/web/test/e2e-m3a-defects.mjs`（首轮 9 DEFECT + 1 FIXED；D-4 复验树 8 DEFECT + 2 FIXED（D-1e、D-4）；D-5 复验树 8 DEFECT + 2 FIXED（D-1e、D-5）；**D-1 集成验证树 3 DEFECT（D-2、D-3、D-7）+ 7 FIXED（D-1a/b/c/d/e、D-4、D-5）**；**R1 验证树（+PR #44 `1f5ac03` + PR #38 + PR #39，未含 PR #40）6 DEFECT（D-1a/b/c/d、D-2、D-7）+ 4 FIXED（D-1e、D-3、D-4、D-5）**；**D-7 / O-2 复验树（PR #47 `b35cf6f`，基 `51b0ab1`）8 DEFECT（D-1a/b/c/d、D-2、D-3、D-4、D-5）+ 2 FIXED（D-1e、D-7）**；**D-2 隔离验证树（PR #49 `f421ef5` + 本 PR `5c3d6fc`）8 DEFECT（D-1a/b/c/d、D-3、D-4、D-5、D-7）+ 2 FIXED（D-1e、D-2）**；**D-2 全量集成树（本 PR `937a789` + 本次提交 + PR #49 + #40 + #38 + #39 + #44 + #47）10 FIXED + 0 DEFECT · exit 0**；**终验（main `658ce19` + 本 PR）10 FIXED + 0 DEFECT + 0 SKIP · exit 0**（日志 `docs/qa/m3a-evidence/final-main/defects-run.txt`））。API 级回归守卫：`apps/web/test/m3a-acceptance.test.ts`。

### D-1（P0，owner 建议 @valve；涉及 Web host 文件路由与 `wire()` 的 `file_url`）— 上传的图片/文件/附件在 Web UI 不可显示、不可下载

**状态：已修复并复验并已合入 main（FIXED，2026-12-24，PR #40 `acacec8` / 修复提交 `7656f52`；复验树 `verify/dev-66-integration`；squash 合入 main @ `adf41b2`；终验探针 D-1a..e FIXED）**

- **复现**（`defects` D-1a..d，截图 `docs/qa/m3a-evidence/defects/D-1-uploaded-file-dead-links.png`、`D-1-note-image-file-broken.png`）：
  1. 任意成员上传 `lecture.md` / `diagram.png`（`POST /companion/items/upload`）。
  2. `GET /companion/items/:id` 返回 `file_url: "app://bilimind/api/companion-files/<id>"`（探针 D-1a）。
  3. 打开该文件笔记 `/app/notes/<id>`：**Open** 与 **Download** 的 `href` 均为 `app://bilimind/...`（D-1b）。
  4. 在普通笔记中用 `/image` 插入刚上传的 PNG：控制台报 CSP 违规 `Loading the image 'app://bilimind/api/companion-files/...' violates the following Content Security Policy directive: "img-src 'self' data: blob: https:"`，页面显示 `diagram.png isn't available offline`（D-1c）。
  5. 用 `/file` 插入 `lecture.md`：文件块的 Download 链接同为 `app://bilimind/...`（D-1d）。
- **期望**：Web 自托管下图片在笔记内渲染、文件/附件/照片可预览或下载；`file_url` 与实例同源且请求能通过鉴权。
- **实际**：`app://` scheme 在浏览器无法解析，且即使改为相对路径，`/api/companion-files/:id` 在 `apps/web/src/app.ts:219` 仅接受 `Authorization: Bearer`（`<img>`/`<a>` 不会带 Bearer，只有 SPA 的 fetch 封装会带）；CSP 还拦下 `app://` 图片。文件字节在服务端完好（D-1e sanity：Bearer + API 可 200 取回）。
- **推测区域（inferred）**：`apps/companion/overlay/shell/src/api/rows.ts:23` `ORIGIN = 'app://bilimind'`（`wire('items')` 生成 `file_url`）与 `lessons/wire.ts:124` 同类硬编码；`apps/web/src/app.ts:219` 文件路由的 Bearer-only 校验；`Image.vue` / `File.vue` / `CaptureView.vue` 直接使用 `file_url`。修复需同时解决 URL 同源与媒体/下载请求的鉴权（cookie 或 blob fetch）。
- **修复（PR #40，`acacec8` / 修复提交 `7656f52`）**：`file_url` 与课程附件 `url` 按请求来源生成（web host 用请求 Host；`BILIMIND_TRUST_PROXY=1` 时取 `X-Forwarded-Host`/`Proto`；桌面端仍 `app://bilimind`）；web host 仅对 `GET/HEAD /api/companion-files/:id` 与 `/api/attachments/:uuid/file` 接受 SPA `bilimind_token` cookie（同一 `auth.verify`：哈希/过期/吊销），其他路由与写请求仍只认 Bearer；未改 `exported/`、无需前端配合。
- **复验结果（verified）**：`e2e-m3a-defects.mjs` D-1a..d 由 DEFECT 转 FIXED、D-1e 保持 FIXED；鉴权边界独立探针 55/55 通过（无凭据/无效/过期/吊销 401，cookie 仅两个文件路由 GET/HEAD，写请求只认 Bearer，无效 Bearer 不回退 cookie）；web 90 passed + 1 expected fail（含新增 D-1 用例，`m3a-acceptance.test.ts` 9/9）、companion 229 passed、`e2e-m3a` strict 112/112 PASS、U-2 11 项全 PASS；回归守卫与完整命令输出见 §1「D-1 复验」与 §6；复验截图 `docs/qa/m3a-evidence/verify/d1/`。**D-1 复验成立，本缺陷可判修复完成（DEV-66）。**

### D-2（P2，**已修复并复验**；PR #49 `f421ef5` / DEV-70，已合入 main `e9c1c06`；首轮 owner 建议 @palette）— Notes「+ → From Notion」落到 404 兜底页

**状态：已修复并复验并已合入 main（FIXED，2026-12-24，PR #49 `f421ef5` / DEV-70；复验树 `verify/d-2` 与 `verify/d-2-integrated`；PR #49 于 2026-12-24T14:12:20Z squash 合入 main @ `e9c1c06`）**

- **复现**（`defects` D-2，截图 `docs/qa/m3a-evidence/defects/D-2-from-notion-404.png`）：`/app/notes` → `New note` → 菜单点击 `From Notion` → URL 变为 `/app/notion`，页面显示 `Nothing here. Nothing you were working on is lost: it is all on this instance. Back to Today`（`error.vue` 兜底）。
- **期望**：官方入口可打开真实导入页；暂未实现时不应作为可点击的 404 入口出现（DEV-33 §4「不能出现 404 页面/假按钮」）。
- **实际（首轮）**：`NewList.vue` 的 `notion()` 导航到 `/app/notion`，但 `exported/app/pages/app/` 与 `overlay/app/pages/app/` 均无 `notion.vue`（`companion/imports/notion.ts` 客户端已有 `importNotionZip`）。同一路径也出现在课程 `+ New` 菜单的「From Notion…」（未逐一执行，推断同路由）。
- **依据与修复（PR #49 `f421ef5`，分支 `agent/palette/dev-70-from-notion-import`）**：`exported/` 与上游 `bilimind/desktop` 均无 `notion.vue` 页面，也无 `/companion/imports/notion*` 服务端路由，但官方对 `/app/notion` 的行为契约存在（`exported/app/companion/imports/notion.ts` 的 `importNotionZip` / `notionStatus` / `connectNotion` / `notionPages` 注释写明「`/app/notion` draws both」，`layouts/companion.vue:108` 路由标题 `shell.placeNotion`，7 语种 `settings.notion.*` 全套文案，`types.ts` 的 `import` 来源与 `today.sig.from.import`）。修复按官方契约在 overlay 补齐：`overlay/app/pages/app/notion.vue`（双入口页：导出 zip 门含步骤/选择/结果 `importWords` + `Open {place}` / `Check the deadlines` / 错误态；页面选择器门仅 `status.available` 时渲染，本实例 `available:false` 隐藏；`Goes in` 可选 My notes 或课程，支持 `?subject=` 预选）；`overlay/shell/src/api/imports/notion.ts` + `handler.ts`（`GET/POST /companion/imports/notion`：zip → `.md` 为真实 page（`meta.seed_html`、子页嵌套、重复导入跳过不覆盖/不复活）；作业 CSV → 一条 pending `import` signal（确认前不进日历、重复不重提）；非作业表忽略；`/connect`、`/pages` 返回 503 明示未配置）；`Changes.vue` overlay + `proof/signals.ts` + `rules.ts`（My notes 导入的 deadline 在 Today 选课程后应用，`apply` 支持按 fact 索引的 `subjects`；`signals.channel` 接受 `import`）；`overlay/app/companion/imports/markdown.ts` + `composables/useMarkdown.ts`（官方安全 Markdown 渲染器抽出前后端共用，客户端导出不变）。`exported/` 0 改动；**导入结果不含附件项**（Notion 导出第 2 步关闭 files/images，图片 Markdown 按官方渲染器降级为链接、不抓外链），**不依赖 D-1**。
- **复验结果（verified，@filter，§11）**：隔离树（PR #49 `f421ef5` + 本 PR `5c3d6fc`）`defects` D-2 → **FIXED**（`url=http://127.0.0.1:<port>/app/notion`，`text="Bring in your Notion · BiliMind …"`），其余探针保持原状（D-1a/b/c/d、D-3、D-4、D-5、D-7 为 DEFECT；D-1e FIXED）；独立浏览器导入流程 **25/25 PASS**（Notes 与课程两个入口、真实 zip 导入/渲染/转义/刷新、Today 待确认 signal 与选课程应用、重复导入幂等、picker 门隐藏与 503、0 控制台错误、0 外联）；全量集成树（含 PR #40/#38/#39/#44/#47）`defects` **10/10 FIXED**、`e2e-m3a` strict **139/139 PASS**、companion **11 files · 246 passed**、web **7 files · 90 passed | 1 expected fail**、双 typecheck exit 0。**D-2 复验成立，本缺陷可判修复完成（DEV-70）；AC-NOTE-09 按 R3b 口径转「通过」（Operator 已确认，DEV-70 评论 `01a2a853`）。** PR #49 已于 2026-12-24T14:12:20Z 合入 main @ `e9c1c06`（squash；update-branch head `42aaddd`）。

### D-3（P1，**已修复并复验**；DEV-68 R1 裁定 → PR #44 `1f5ac03` / DEV-73，已合入 main `308f43b`）— 白板工具集缺 AC-BRD-01 列出的荧光笔与直线工具

- **复现**（`defects` D-3，截图 `docs/qa/m3a-evidence/defects/D-3-board-tools.png`）：打开任意白板，`[role=toolbar] [data-tool]` 为 `select,sticky,shape,connector,pen,text,frame,page,mind,image,ai`；形状选项仅 `Make a box / Make a circle / Make a diamond`；连接线 `drawConnector` 恒画箭头；笔选项仅 4 色 + Fine/Medium/Marker + Eraser。
- **期望（AC 原文）**：「画笔、荧光笔、橡皮、文字、便签、箭头、直线、形状、自由绘制：每项工具可用并产生可见对象/笔迹」。
- **实际**：荧光笔与直线工具不存在；官方白板侧也明确无荧光笔（`components/markup/MarkupToolbar.vue:49` 注释「A whiteboard has no prose, so no highlighter or note」；荧光笔仅存在于笔记 Draw 工具条）。属 AC 措辞与官方导出的缺口：需 @wire 确认是收窄 AC 措辞还是由 @palette 补齐工具。
- **裁定与修复（DEV-68 R1 → PR #44，分支 `agent/palette/647a2d9745bd`，`1f5ac03`，基 `0ed4e8d`）**：14 个新增文件全部位于 `apps/companion/overlay/`（`board/controller.ts`、`board/draw.ts`、`board/model.ts`、`board/palette.ts`、`export/board.ts`、`components/board/Toolbar.vue`、`components/board/Icon.vue` + 7 个 `i18n/locales/<locale>/board.json`），`apps/companion/exported/` 0 改动。**荧光笔**：`Tool` 新增 `highlighter`（Pen 之后，快捷键 `H`）；`HIGHLIGHT = { color: '#ffd447', opacity: 0.34, size: 18 }`；笔迹与 Pen 同走 `strokes` 层并写可选 `Stroke.highlight`（缺省视为普通笔迹）；`syncStrokes`/`drawWet`/PNG-PDF 导出对 `highlight` 笔迹应用 `opacity 0.34` 与固定 `#ffd447`（不随亮/暗主题改），笔宽固定 18px（≈2.57× Pen Marker）随缩放。**直线**：`Tool` 新增 `line`（Arrow 之后，无独立快捷键）；复用 connector 手势并写可选 `ConnectorObj.noArrow`；`drawConnector` 在 `noArrow` 时跳过箭头（实时画布与导出同一路径），吸附/跟随/选中/复制/删除/Undo 沿用 connector。工具条 `ALL`/`HINT` 改为 computed 以翻译新标签与提示（新 i18n 区 `board`，7 locale 各 4 键）；官方 11 项标签、快捷键与相对顺序未改；手机 `PHONE_BAR` 仍官方 5 项，新工具进 `More`（sheet 项加 `data-tool`）。无网络/遥测代码；无后端/API 改动。
- **复验（2026-12-24，@filter，§9）**：`defects` D-3 → **FIXED**；`e2e-m3a` strict **137/137 PASS**（R1 新增 25 项覆盖 §7.7 第 1–9 条与旧文档兼容）；`exported/` 0 改动；0 外部请求；PR #44 CI 4/4 SUCCESS（读取，未等待，`1f5ac03`）。**状态：已修复并复验，已于 2026-12-24T13:40:43Z 合入 main @ `308f43b`；AC-BRD-01 判定改为「通过」。**

### D-4（P2，owner 建议 @palette / @wire）— 缺口分析入口仅对 `session_id` 关联的笔记显示

- **复现**（`defects` D-4，截图 `docs/qa/m3a-evidence/defects/D-4-gap-entry-hidden.png`）：课程下建立 `topic_id` 资料（link 项带 preview 文本）+ 同课程同 topic 的笔记（无 `session_id`）。打开笔记：页面无「What did I miss?」按钮（`count=0`）；同一条笔记调用 `POST /companion/items/:id/gaps` 返回 200、`reason=null`、`compared="Your notes, compared with Reading: memory."` —— 服务端已支持 topic 资料。
- **期望**：课程主题笔记同样可发起「对照课程资料分析笔记遗漏」（AC-NOTE-07 / AI-09）。
- **实际**：`components/page/Workspace.vue:593` 用 `v-if="!quiet && page.session_id"` 隐藏按钮；AI 面板给出的 `What did I miss?` 快捷建议也只在 `item.session_id` 时出现（`companion/ai/suggest.ts:117`）。
- **修复与复验（2026-12-24，@filter）**：PR #39（分支 `agent/palette/dev-69-gap-entry-topic-notes`，`4c8cca6`，基 `2da04be`；`exported/` 0 改动、探针未改）：新增 overlay `apps/companion/overlay/app/companion/doc/gap-entry.ts` 的 `canCompareGaps`（session 笔记恒可；否则需 `subject_id` + `topic_id`，且同课程同 topic 存在 `file`/`recording`/`link` 或非 `made` 的 `page` 资料，排除该笔记自身——与 `notes-ai.ts` 的 `MATERIAL_KINDS` 及过滤一致）；`overlay/app/components/page/Workspace.vue` 按钮门控由 `page.session_id` 改为 `canCompare`；`overlay/app/companion/ai/suggest.ts` 快捷建议共用同一门控，主题笔记的提问语改用 topic 标题；新增 `apps/companion/test/gap-entry.test.ts` 5 例。复验在本地合并树（本分支 + `4c8cca6`）实跑：`defects` D-4 → `FIXED … buttons=2 apiStatus=200 reason=null compared="Your notes, compared with Reading: memory."`；`e2e-m3a` strict 111/111 PASS（session 笔记缺口分析引用/编造丢弃/Add callout/无资料不调用模型全数 PASS）；`m3a-acceptance.test.ts` 71 passed · 6 expected fail；`@bilimind/companion test` 219 passed。补充浏览器核对：带资料主题笔记的 AI 面板「Suggested questions」含 `What did I miss?`（prompt `What did I miss from How memory works? Compare my notes with the class materials.`），点击即作为提问发送到助手会话；无资料主题笔记 `buttons=0`、建议列表无该项、`POST /gaps` 返回 200 `reason=no-material`、fake provider 调用增量 0。**状态：已修复，复验通过，已合入 main @ `d892999`（2026-12-24；PR #39）；终验探针 D-4 FIXED。**

### D-5（P1，**已修复并复验**；PR #38 `6dd30cc` / DEV-67；首轮 owner 建议 @palette（`store.upsert` 整行发送）/ @valve（API 字段级合并策略））— 两设备并发：旧整行 PATCH 静默覆盖另一设备刚改的字段

- **首轮复现（浏览器）**（`defects` D-5，截图 `docs/qa/m3a-evidence/defects/D-5-stale-row-clobber.png`）：两独立浏览器 context 同时打开 `/app/notes`（均加载到同一笔记行 `pinned=false`）；设备 A 对该笔记 `Pin to the top`（服务端 `pinned=true` 已确认）；设备 B（未刷新、仍持旧行）把它 `Move to… → 课程`；最终行 `{subject_id: 课程, pinned: false}` —— A 的置顶被静默改回。
- **首轮复现（API）**：`api-m3a` 用例「two devices: field-level PATCHes merge; a raw whole-row PATCH (which the SPA no longer sends) …」复现 `pinned: true` → 旧整行 `{...row, subject_id, title}` PATCH → `pinned: false`（该用例保留，记录服务端无版本校验的语义）；首轮同文件 `it.fails('DATA-03 guard: …')` 记录期望。
- **期望（AC-DATA-03）**：不静默覆盖；冲突按明确定义策略处理且结果可见、可恢复。
- **首轮实际**：服务端 `PATCH` 按字段覆盖（字段级 PATCH 合并不丢字段），但 SPA `store.upsert`（`companion/store.ts:469-478`）对已存在行发送**整行**（`{...next, ...patch}`，含设备加载时的旧 `pinned` 等），导致后写设备覆盖另一设备刚改的字段；无版本校验/冲突提示。文档（笔记正文/白板）因 Yjs CRDT 合并不受影响。
- **修复（PR #38，`agent/palette/dev-67-stale-row-clobber` @ `6dd30cc`）**：overlay 覆盖 `apps/companion/overlay/app/companion/store.ts` 的 `upsert`——对已存在行调用 `editFields(before, patch)`（`apps/companion/overlay/app/companion/row-patch.ts`），只发送与本地副本不同的字段，并附带 `id` + 本地 `created_at` 让 http repo 走 PATCH；新行仍整行 POST；离线 outbox 回放同一字段级 payload。单测 `apps/companion/test/row-patch.test.ts`（6 个，含 A 置顶/B 移动序列）。`exported/` 未改。
- **复验结果（2026-12-24，main `0ed4e8d` + PR #38 + 本 PR 合并态）**：`defects` D-5 → **FIXED**（`subject_id=true pinned=true`，截图 `defects/D-5-fixed-row-merge.png`）；`api-m3a` DATA-03 守卫改为覆盖 SPA 实际发送的字段级 payload（经 `editFields` 计算）并转绿（8/8）；`e2e-m3a` 新增双设备行冲突浏览器检查 PASS（截图 93）；详见 §8。
- **残余（未修，不属 D-5 修复范围）**：同一字段并发仍为后写覆盖（`updateRow` `{...row, ...fields}`，无版本校验/ETag、无冲突提示/恢复 UI）；「行级后写胜」的架构描述（`docs/architecture/self-hosted-web.md:137`）已落后于现状（现为字段级合并不丢异字段 + 同字段后写胜）。**终验收敛（2026-12-25）**：DEV-76 / R4 裁定（`docs/product/m3a-ac-rulings.md` §9，Operator 已接受，PR #56 `9343d11` 已合入 main）将上述策略定为 AC-DATA-03 的定义策略；§9.7 判据 1–6 逐条核对与新增 `R4-3`..`R4-6` API 断言见 §12.3；**AC-DATA-03 转「通过（R4 口径）」**；D-5 已合入 main @ `a18f9a8`，终验探针保持 FIXED。

### D-7（P3，**已修复并复验**；PR #47 `b35cf6f` / DEV-71；首轮 owner 建议 @palette）— 白板 AI 失败态有原因文案，但同 popover 内没有重试控件

**状态：已修复并复验并已合入 main（FIXED，2026-12-24，PR #47 `b35cf6f` / DEV-71；squash 合入 main @ `9662ded`；终验探针 D-7 FIXED）**

- **复现**（`defects` D-7，截图 `docs/qa/m3a-evidence/defects/D-7-board-ai-no-retry.png`）：provider 返回 500 时打开白板「Map the topics」→ 点击「Map this course's topics」→ popover 显示原因 `We could not draw the map just now. Try again in a minute.`，但 `retryButtons=0`（`components/board/AiPopover.vue:180-185` 的 error 分支只有 `<p>`）。关闭再重新打开 popover 可再次发起并成功（`e2e-m3a`「retrying after the failure maps」PASS）。
- **期望（AC-BRD-07）**：失败给出原因与重试。
- **实际（首轮）**：原因可见、可通过重开 popover 重试，但无直接重试按钮；建议在错误分支加一个 Try again 按钮（调用同一 `map(scope)`）。
- **修复（PR #47 `b35cf6f`，`agent/palette/dev-71-board-ai-retry-and-starter-root`）**：overlay `apps/companion/overlay/app/components/board/AiPopover.vue` 失败分支保留原因并加 `role="alert"`，在同一 popover 内新增 `Try again` 按钮（`data-act="retry-map"`）；错误态记录失败 `scope`，重试调用同一 `map(scope)`；`nextTick` 后把焦点落到重试控件。`exported/` 未改。
- **复验结果（verified）**：`defects` D-7 转 **FIXED**（`errorSeen=true retryButtons=1`）；独立浏览器探针确认失败态 `alert=1 retryButtons=1 retryAct=1 focus=retry-map`，点击 `Try again`（不关闭 popover）后 `mapCalls=1` 且映射成功；再次失败后重试仍成功且保持一棵树；`e2e-m3a` AC-BRD-07 全组通过（含 `retrying after the failure maps` 与本 PR 新增的 popover 内重试检查，截图 `verify/dev71/dev71-01-D-7-error-try-again.png`、`88-board-ai-retried.png`）。**D-7 复验成立，本缺陷可判修复完成（DEV-71）；AC-BRD-07 转「通过」（配合 O-2）**；详见 §10。

## 4. 观察项与口径（不阻塞为独立缺陷，交 @wire / @trigger 定性）

- **O-1（AC-NOTE-06 口径，P2 级别内容差异；已由 DEV-68 R2 裁定收敛）**：官方笔记编辑器没有“原地 AI 改写/补全选区并可撤回”的入口；AI 能力通过 assistant 面板的快捷动作（Summarise / Turn this into flashcards / Continue writing）、选区 Ask、BubbleBar「Make a card」、缺口分析「Add callout」以及聊天动作卡（Save note / Add cards / Make whiteboard / quiz）提供。结果可保存（新页/卡片/白板/批注）、可编辑、可再生成（Ask again / Compare again），但不在原笔记上原地应用或 Undo（区别于 D-1 等运行时缺陷）。**裁定与终验**：R2（DEV-68 §2，`docs/product/m3a-ac-rulings.md`）收窄 AC 措辞——以官方入口与结果形态为通过标准，不补齐原地改写/补全或编辑器内 Undo；AC-NOTE-06 按 §2.5 逐条核对后转「通过」，AC-NOTE-03 备注改为「符合 R2 口径」（§12.2；`e2e-m3a` 新增 R2 组 7 项，终验 146/146）。
- **O-2（白板 AI 第二棵树，P3，@palette 评估）**：在课程内新建空白白板（`source: made`，未设模板）首次打开时，`BoardTab.setOut` 会用 `buildStarter` 建一个以白板标题命名的占位 root（如 `Biology map`）；AI「Map the topics」按 root 文本匹配（`applyMapPlan`），匹配不到 `Learning how to learn`，于是新增第二棵树（`BRD-07` 证据 `roots=2`，截图 85 可见一个完成的课程 map，占位 root 在画布外）。建议：课程内未命名/占位 root 与课程 root 对齐或在首次映射时替换。**状态：已修复并复验（PR #47 `b35cf6f` / DEV-71，已合入 main @ `9662ded`）**——`buildStarter` 标记占位 root（`overlay/app/companion/board/starter-root.ts`），首次映射由 `applyMapPlan` / `applyMap` 在同一事务内把占位 root 的文本/来源/颜色替换为地图 root 并清除标记（被编辑、已有子节点、seeded 与模板白板不替换；无标记旧文档按「唯一 root 且文本=白板标题」识别）；复验：课程内新建无模板白板（标题 `Biology map`）首次映射后 `mind=8 roots=1 root=Learning how to learn`、占位文本消失、`starter_root` 标记清除，再次失败/重试仍 `roots=1`（§10）。
- **O-3（AC 口径）**：
  - 「归档」：官方 notes 数据模型与 UI 无独立归档状态（`items` 无 `archived_at`；仅 courses 可 Archive）。笔记通过「Move to…」归入课程 / My notes、置顶、嵌套、删除+Undo 组织；本报告按官方行为判定 AC-NOTE-01（R3a 收窄口径，`m3a-ac-rulings.md` §3）。
  - 「导入 Word/Markdown/HTML」：官方 exported 无“文档转可编辑页面”的导入器；「Upload files」把 md/docx/图片作为附件项保存，HTML/SVG 出于安全在 `sniff()` 被拒（422 + 明确原因）；「From Notion」是官方唯一文档导入入口，已由 PR #49 还原为真实导入页并经复验（D-2 → FIXED，§11）；导入口径见 DEV-68 R3b（Operator 已确认，DEV-70 评论 `01a2a853`），HTML/SVG 422 拒绝属合规，不要求文档→可编辑页面转换。
  - 「课程页标签」：以 main 的官方课程页为准：home 固定 tab + 打开的 lesson/note/board 文档 tab；home 内视图为 Path/Grades/Notes/Materials/Practice（Grades 仅课程有成绩/权重时出现）。
- **O-4（E2E 测试细节）**：`e2e-m3a.mjs` 使用 document 级 `<input type=file>` shim 规避 headless 原生文件对话框的事件不稳定（浏览器事件丢失时后续所有原生 chooser 都会被阻塞），仍经同一 `change` 处理器与上传/插入代码路径；非产品缺陷。
- **O-5（验收附带发现；已修复并合入 main）**：`POST /companion/items/upload` 不接收 `topic_id` 表单字段（只认 `subject_id` / `session_id`），因此通过上传给某个 topic 挂资料目前只能走 link/page 项；与 D-4 一并引发“主题级资料”的可用性问题，建议 @valve 评估。**处理结果（verified）**：DEV-72（PR #37 `dc65841`，已合入 main）——上传接口接收 `topic_id`；DEV-75（PR #52 `86ed2cb`，已合入 main）——课程主题内上传携带 `topic_id`。终验 `api-m3a` gaps 主题资料用例通过。

## 5. unknown 清单

| # | 项 | 关联 | 原因 | 获取方式 |
|---|---|---|---|---|
| U-1 | 真实 Operator provider（DeepSeek/OpenRouter 真实 key）下笔记 AI 生成/补全/改写、缺口分析、白板映射的输出质量与计费 | NOTE-06/07、AI-09、BRD-07 质量面 | 环境无 Operator key；按 issue 口径用 fake provider 验证链路（不伪造质量结论） | Operator 在 Settings 录入真实 key 后走一遍缺口分析/由笔记生成/白板映射，核对输出与 Spending |
| U-2 | 笔记中“粘贴/拖拽图片、文件、链接”的端到端行为（AC-NOTE-11 子项） | AC-NOTE-11 | **已结（verified，2026-12-24）** — `apps/web/test/e2e-m3a-u2.mjs` 实跑 11 项全 PASS：粘贴 URL→生成链接并跨刷新保留；粘贴剪贴板图片→插入 image 块（`data:image/png` 内嵌文档，不生成独立 item），渲染并跨刷新保留；拖图片到笔记页 / 拖 md 到窗口→上传为 My notes 的照片/文件项（toast「Saved to My notes」，`file_url` 同源），可重开（照片项渲染同源图片；文件项 Download 同源且 cookie 取回 200）；真实鼠标拖链接到编辑器→生成 anchor 并跨刷新保留。落地行为：拖入页面不嵌入当前笔记，而是存入 My notes 后单独打开（官方行为）；嵌入笔记用 `/image`、`/file` | 已执行，无残留 unknown |
| U-3 | 真机 iOS/Android 浏览器下打印/存 PDF 与文件下载的系统行为 | AC-NOTE-10、NOTE-09 | 仅以 390×844 Chromium 视口 + `window.print` stub 验证触发与打印根内容 | 真机 Safari/Chrome 手测（或 BrowserStack）复跑手机导出/打印 |
| U-4 | 白板「Turn this board into notes」快捷动作与「Revision map」模板打开后的内容 | AC-BRD-09/05 | 前者仅未单独执行（与已验证的 note→mind map / save note 同一 `runAction`/`create_page` 链路）；后者仅验证菜单项与同一 `buildBoard('revision')` 通道 | 后续快速补测或复验时顺带执行 |

> **终验后状态（2026-12-25）**：仍开放的非阻塞边界为 U-1、U-3、U-4（记录为未覆盖边界，不计入 24 条 AC 判定的 unknown=0）；U-2 已结。另见测试侧观察 F-1（§12.5）。

## 6. 证据索引

- **浏览器 E2E（本 PR 落盘）**：`apps/web/test/e2e-m3a.mjs` — **112 项检查全部 PASS**（D-5 复验合并态 main `0ed4e8d` + PR #38 + 本 PR；`BILIMIND_E2E_STRICT=1` 实跑 exit 0；日志 `docs/qa/m3a-evidence/e2e-m3a-run.txt`）。覆盖：笔记首页/搜索/模板/新建/改名/移动/置顶/嵌套/删除+Undo（NOTE-01/03）；16 类富文本节点插入/保存/重开（NOTE-02）；自动保存/保存失败提示与重试/刷新/重登/服务重启（NOTE-04）；@mention/PageLink/删除目标缺失态（NOTE-05）；缺口分析+引用+编造丢弃+添加 callout+无资料（NOTE-07/AI-09）；由笔记生成闪卡/思维导图/测验与保存 AI 笔记（NOTE-06/08）；Word/Markdown/纯文本/打印导出 + 手机导出/打印（NOTE-09/10）；600 段长文档（NOTE-11）；课程视图 Path/Grades/Notes/Materials/Practice 写读与文档 tabs（CRS-03）；白板 10 工具/对象操作/相机/撤销重做/模板/图片/页面卡/PG+PDF 导出/单用户状态/由页面创建白板（BRD-01..10）；白板 AI 映射/失败/重试（BRD-07）；两设备并发笔记与白板合并，**以及双设备行级冲突（A 置顶 + B 旧行移动 → 两改均保留，D-5 新增）**（DATA-03）；手机 390 与平板 768 视口；0 外部 HTTP(S) 请求。**D-4 复验树**（本分支 + PR #39 `4c8cca6`，在新增 D-5 检查之前）实跑 **111/111 PASS**。**R1 扩展后全量 137 项**（+25 项：桌面 1280×800、白板 highlighter/line、手机 More、旧文档兼容）；验证树上 strict 实跑 **137/137 PASS**（日志 `docs/qa/m3a-evidence/dev-73/e2e-m3a-run.txt`，详见 §9）。**D-7 / O-2 复验（PR #47 `b35cf6f` 构建；基于 R1 扩展前的 `5c3d6fc` 脚本）**：新增 `AC-BRD-07 Try again in the failed popover maps the topics in place and keeps one tree` 并将首张 AI map 检查收紧为 `roots=1` 且占位 root 消失，PR #30 现为 **138 项**（137 + 1）；PR #47 构建上，原样脚本实跑 **111 PASS / 1 FAIL**、加两条检查后实跑 **112 PASS / 1 FAIL**（唯一 FAIL 为 AC-DATA-03 旧行 PATCH，依赖 PR #38；日志 `docs/qa/m3a-evidence/verify/dev71/e2e-m3a-run.txt`）。**D-2 复验**新增 `AC-NOTE-09 Notes "From Notion" opens the real import screen, not the not-found fallback` 1 项，PR #30 现为 **139 项**；全量集成树上 strict 实跑 **139/139 PASS**（日志 `docs/qa/m3a-evidence/verify/d2/e2e-m3a-run.txt`，§11）。**终验（main `658ce19` + 本 PR）**：新增 R2 组 7 项（`AC-NOTE-06 (R2 补全)` ×3、`(R2 改写)` ×3、`(R2 再生成)` ×1），共 **146 项**；strict 实跑 **146 PASS · 0 FAIL · 0 SKIP · exit 0**（日志 `docs/qa/m3a-evidence/final-main/e2e-m3a-run.txt`，§12）。
- **API 级回归（本 PR 落盘）**：`apps/web/test/m3a-acceptance.test.ts` — **8 通过**（D-5 复验合并态：原 `it.fails` 已改为普通 DATA-03 守卫；首轮为 7 通过 + 1 expected fail）。用例：notes CRUD/过滤/墓碑/重启；page 文档 Yjs 双设备合并/幂等/压缩/重启/非法输入；字段级 PATCH 合并 vs 原始整行覆盖（记录服务端语义）；**DATA-03 守卫**（`editFields` 产出 SPA 字段级 payload → PATCH → `{pinned: true, subject_id}`）；gaps 引用过滤/no-material/非 page 拒绝/503；board map 引用过滤/无课程拒绝/503；chat create_page/create_cards/create_board/quiz 动作与线程持久化；上传嗅探/拒绝 HTML+SVG/字节回取。**D-4 复验树**（未改本文件）实跑 `71 passed | 6 expected fail`。**D-1 复验**新增「builds file links on the instance origin and accepts the session cookie only on GET/HEAD file routes」，`m3a-acceptance.test.ts` **9/9 通过**（依赖 PR #40 修复）。**终验**新增 R4 组 4 条（`R4-3 same field…`、`R4-4 delete vs stale edit…`、`R4-5 card order…`、`R4-6 lesson time…`），**13/13 通过**（日志 `docs/qa/m3a-evidence/final-main/api-m3a-run.txt`，§12）。
- **缺陷复现（本 PR 落盘）**：`apps/web/test/e2e-m3a-defects.mjs` — 首轮 / main 基线：DEFECT D-1a/D-1b/D-1c/D-1d/D-2/D-3/D-4/D-5/D-7（9 个），FIXED D-1e（sanity）；**D-4 复验树**（+PR #39 `4c8cca6`）：DEFECT D-1a/D-1b/D-1c/D-1d/D-2/D-3/D-5/D-7（8 个），FIXED D-1e、D-4（2 个）；**D-5 复验树**（+PR #38 `6dd30cc`，不含 PR #39）：DEFECT D-1a/D-1b/D-1c/D-1d/D-2/D-3/D-4/D-7（8 个），FIXED D-1e、**D-5**（`subject_id=true pinned=true`，2 个；日志 `docs/qa/m3a-evidence/defects/d5-recheck-defects-run.txt`）。**D-1 集成验证树**（+PR #40 `acacec8` +PR #38 +PR #39）：**DEFECT D-2/D-3/D-7（3 个），FIXED D-1a/D-1b/D-1c/D-1d/D-1e、D-4、D-5（7 个）**；隔离 D-1 树（PR #40 `7656f52` + 本 PR `36d8b42`）：D-1a..e FIXED、其余 5 个 DEFECT。**R1 验证树**（+PR #44 `1f5ac03` + PR #38 + PR #39，未含 PR #40）：DEFECT D-1a/b/c/d、D-2、D-7（6 个），FIXED D-1e、**D-3**（`tools=select,sticky,shape,connector,line,pen,highlighter,text,frame,page,mind,image,ai`）、D-4、D-5（4 个；日志 `docs/qa/m3a-evidence/dev-73/defects-run.txt`）。探针文件本身未改；D-3 断言原样由 DEFECT 转 FIXED。**D-7 / O-2 复验树（PR #47 `b35cf6f`，基 `51b0ab1`）**：DEFECT D-1a/D-1b/D-1c/D-1d/D-2/D-3/D-4/D-5（8 个），FIXED D-1e、**D-7**（`errorSeen=true retryButtons=1`，2 个；日志 `docs/qa/m3a-evidence/verify/dev71/defects-run.txt`）。**D-2 隔离验证树（PR #49 `f421ef5` + 本 PR `5c3d6fc`）**：DEFECT D-1a/D-1b/D-1c/D-1d/D-3/D-4/D-5/D-7（8 个），FIXED D-1e、**D-2**（`url=…/app/notion`，`text="Bring in your Notion …"`，2 个；日志 `docs/qa/m3a-evidence/verify/d2/d2-isolated-defects-run.txt`）。**D-2 全量集成树（本 PR `937a789` + 本次提交 + PR #49 + #40 + #38 + #39 + #44 + #47）**：**10 FIXED，0 DEFECT，exit 0**（日志 `docs/qa/m3a-evidence/verify/d2/d2-integrated-defects-run.txt`）。**终验（main `658ce19` + 本 PR）**：**10 FIXED，0 DEFECT，exit 0**（日志 `docs/qa/m3a-evidence/final-main/defects-run.txt`）。
- **U-2 浏览器用例（本 PR 落盘）**：`apps/web/test/e2e-m3a-u2.mjs` — **11 项全部 PASS**（粘贴链接/剪贴板图片、拖图片到页面、拖文件到窗口、拖链接；真实剪贴板与真实鼠标拖拽，未接入 CI）。
- **复验证据（本 PR 落盘）**：`docs/qa/m3a-evidence/verify/d1/`（2 张：`e2e-m3a-defects.mjs` 复验运行写入的 D-1 探针截图——`D-1-note-image-file-broken.png` 可见 120×80 图片已渲染、文件块显示下载按钮；同次复跑写入的 D-2/3/4/5/7 截图与 `defects/` 初验一致，未重复入库）；`docs/qa/m3a-evidence/verify/u2/`（7 张：`e2e-m3a-u2.mjs` 写入）。**R1 复验证据**：`docs/qa/m3a-evidence/dev-73/e2e-m3a-run.txt`（137 PASS）、`docs/qa/m3a-evidence/dev-73/defects-run.txt`（D-3 FIXED）；新增截图 98–100。**D-7 / O-2 复验证据**：`docs/qa/m3a-evidence/verify/dev71/`（3 张截图 `dev71-00-starter-placeholder.png`、`dev71-01-D-7-error-try-again.png`、`dev71-02-O-2-one-tree.png` + 日志 `defects-run.txt`、`e2e-m3a-run.txt`、`focused-retry-o2-probe.txt`）。**D-2 复验证据**：`docs/qa/m3a-evidence/verify/d2/`（日志 `d2-isolated-defects-run.txt`、`d2-integrated-defects-run.txt`、`verify-run.txt`、`e2e-m3a-run.txt`；截图 `D-2-from-notion-404.png`（复验后为真实导入页）、`d2-notion-page.png`、`d2-import-result.png`、`d2-imported-page.png`、`d2-today-import-signal.png`、`d2-course-notion-prefill.png`、`d2-course-import-result.png`）。
- **截图**：`docs/qa/m3a-evidence/`（既有 42 张 + R1 新增 3 张 + D-7 / O-2 新增 1 张（88）= 46 张 + 终验新增 1 张（54）= 47 张；编号：01–06 笔记首页/搜索/模板/手动/归档置顶/删除后、10–11 节点全类型与重开、12 长文档、20–21 保存失败与重试、30 缺失链接页、40–42 缺口面板/添加后/无资料、50–53 闪卡/思维导图白板/测验/保存 AI 笔记、**54 R2 补全/改写（终验）**、60–61 桌面与手机导出、70–75 课程首页/成绩/笔记/资料/练习/标签、80–88 白板工具/对象/相机/重载/模板/AI 映射/AI 错误/由页面创建/AI 原地重试（88）、90–93 两设备笔记 A/B、白板与行级冲突（93）、95–97 手机与平板、**98 手机 More 高亮/直线、99 R1 白板高亮+直线、100 R1 重启后**）；`docs/qa/m3a-evidence/defects/`（8 张：D-1×2、D-2、D-3、D-4、D-5、D-5-fixed、D-7 + 复验探针日志）；`docs/qa/m3a-evidence/final-main/`（终验日志 6 份：`api-m3a-run.txt`、`e2e-m3a-run.txt`、`defects-run.txt`、`e2e-m1-run.txt`、`e2e-m2a-run.txt`、`e2e-m3b-run.txt`）。
- **既有测试基线**：首轮（main `2dc00cd`）`pnpm typecheck` 6 包 Done；`pnpm --filter @bilimind/web test` 5 files · 58 passed + 1 expected fail；`node apps/web/test/e2e-m1.mjs`（M1 基线）在改动前本地实跑 29/29 PASS。D-5 复验合并态（main `0ed4e8d` + PR #38 + 本 PR）：`pnpm typecheck` 6 包 Done；companion 8 files · **220 passed**（含 `row-patch.test.ts` 6 例）；web 6 files · **73 passed | 4 expected fail**（77；4 个 expected fail 属 DEV-54 的 m3b 缺陷守卫）。D-4 复验树（本分支 + PR #39）：companion 8 files · **219 passed**（含 `gap-entry.test.ts` 5 例）；web 6 files · **71 passed | 6 expected fail**。**D-1 集成验证树（main `d753621` + PR #40 `acacec8` + PR #38 + PR #39 + 本 PR）**：`pnpm --filter @bilimind/web typecheck` exit 0；companion 9 files · **229 passed**；web 7 files · **90 passed | 1 expected fail**（91）；`e2e-m3a` strict **112 PASS · 0 FAIL**；`e2e-m3a-defects` 7 FIXED / 3 DEFECT；`e2e-m3a-u2` **11 PASS**；`dist/main.cjs` 4796 KB。**R1 验证树（main `51b0ab1` + PR #44 `1f5ac03` + PR #38 + PR #39 + 本 PR）**：`pnpm typecheck` 6 包 Done；companion 9 files · **227 passed**；web 7 files · **86 passed | 1 expected fail**；`e2e-m3a` strict **137 PASS · 0 FAIL**；`e2e-m3a-defects` 4 FIXED / 6 DEFECT；`dist/main.cjs` 4793 KB。**D-7 / O-2 复验（PR #47 `b35cf6f` 分支）**：`pnpm --filter @bilimind/companion test` 8 files · **226 passed**（含 `starter-root.test.ts` 10 例）；`pnpm --filter @bilimind/companion typecheck` exit 0；`pnpm --filter @bilimind/web typecheck` exit 0；`e2e-m3a` strict（PR #47 构建，更新后脚本 113 项）**112 PASS · 1 FAIL**（唯一 FAIL 为 AC-DATA-03 旧行 PATCH，依赖 PR #38）；`e2e-m3a-defects` 2 FIXED / 8 DEFECT；`dist/main.cjs` 4788 KB。**D-2 全量集成树（本 PR `937a789` + 本次提交 + PR #49 `f421ef5` + PR #40 `acacec8` + PR #38 `2079429` + PR #39 `76fb997` + PR #44 `459ba4d` + PR #47 `b35cf6f`）**：`pnpm --filter @bilimind/companion test` 11 files · **246 passed**（含 `notion-import.test.ts` 7 例）；`pnpm --filter @bilimind/web test` 7 files · **90 passed | 1 expected fail**（91）；companion 与 web typecheck exit 0；`e2e-m3a` strict **139 PASS · 0 FAIL**；`e2e-m3a-defects` **10 FIXED / 0 DEFECT · exit 0**；独立导入流程 **25/25 PASS**；`dist/main.cjs` 4816 KB。**终验（main `658ce19` + 本 PR）**：`pnpm typecheck` 6 包 Done；`TZ=UTC pnpm --filter @bilimind/web test` 7 files · **100 passed**（含 R4 新增 4 条；本机非 UTC 00:07 实跑 98 passed / 2 failed，失败为 `m3b-acceptance.test.ts` 时区依赖，见 §12.5）；`e2e-m3a` strict **146 PASS / 0 FAIL**；`e2e-m3a-defects` **10 FIXED / 0 DEFECT · exit 0**；`e2e-m1` **29 PASS**；`e2e-m2a` **44 PASS**；`e2e-m3b` **165 PASS · 0 XFAIL**；`dist/main.cjs` 4823 KB。

## 7. 合并状态与后续

1. **PR #30（ready for review）**：https://github.com/Self-Command/desktop/pull/30，分支 `agent/filter/dev-53-m3a-acceptance`；仅测试/报告/证据：`docs/qa/m3a-acceptance-report.md`、`docs/qa/m3a-evidence/**`、`apps/web/test/{m3a-acceptance.test.ts,e2e-m3a.mjs,e2e-m3a-defects.mjs,e2e-m3a-u2.mjs}`；无产品代码、无 `exported/` 改动、无 CI 改动。**终验基线**：main `658ce19`（2026-12-24T15:51Z），全部修复 PR 已合入 main：PR #40 `adf41b2`（D-1）、#38 `a18f9a8`（D-5）、#39 `d892999`（D-4）、#44 `308f43b`（D-3）、#47 `9662ded`（D-7 / O-2）、#49 `e9c1c06`（D-2）、#56 `9343d11`（R4 裁定）、#35 `1734c3e`（R1–R3 裁定）、#37 `dc65841` / #52 `86ed2cb`（O-5）、#55 `4964922`（DEV-79）。PR #30 分支已合并 main（非 force）并更新为终验 head；**依赖顺序已清空**（各修复均在 main 上，终验全绿）。合并归 Operator；合并前由 @merge 复核并跑 required checks。
2. **缺陷路由（@trigger）**：全部关闭 —— D-1（PR #40 `adf41b2`）、D-2（PR #49 `e9c1c06`）、D-3（PR #44 `308f43b`，R1 补齐）、D-4（PR #39 `d892999`）、D-5（PR #38 `a18f9a8`）、D-7 / O-2（PR #47 `9662ded`）、O-5（PR #37 `dc65841` / PR #52 `86ed2cb`，DEV-72 / DEV-75）；终验 `e2e-m3a-defects.mjs` **10/10 FIXED**。
3. **口径裁定**：R1 / R2 / R3a / R3b / R3c（DEV-68，PR #35 `1734c3e`）与 R4（DEV-76，PR #56 `9343d11`）已落盘并合入 main；AC-NOTE-06 按 R2、AC-DATA-03 按 R4 在终验收敛（§12）。R3a 归档口径的 Operator 确认记录以 DEV-68 / DEV-70 线程为准；AC-NOTE-01 按 R3a §3.4 口径记「通过」。
4. **CI 门禁**：`e2e-m3a.mjs` 已实现 strict（`CI=true` 或 `BILIMIND_E2E_STRICT=1` 下 SKIP 即 exit 1）并本地 strict 全绿（146/146）；`ci.yml` 未改（@merge lane）。建议 @merge 在 `web smoke` job 新增一步 `BILIMIND_E2E_STRICT=1 node apps/web/test/e2e-m3a.mjs`（复用同一构建，无新依赖；现为 146 项，运行约 3–4 分钟）。`e2e-m3a-u2.mjs` 依赖真实剪贴板/拖拽，保持非 CI。
5. **仍开放（非阻塞）**：U-1、U-3、U-4；测试侧发现 F-1（`m3b-acceptance.test.ts` 时区依赖，§12.5，建议另立 P3 测试单）。**已结**：D-1..D-5、D-7、O-2、O-5、U-2、O-1（R2）、AC-DATA-03 残余（R4）。

## 8. D-5 复验记录（DEV-67 / PR #38，2026-12-24）

### 8.1 复验合并态

- 基线：main `0ed4e8d`（`git merge-base` 校验）；合并 `origin/agent/palette/dev-67-stale-row-clobber`（`6dd30cc`）与本 PR（`agent/filter/dev-53-m3a-acceptance`，基于 `36d8b42`）；本地验证分支 `verify/d-5`。合并无冲突；`apps/companion/exported/` 无改动；PR #38 的 overlay `store.ts` 与 `exported/app/companion/store.ts` 的差异仅 3 处（`row-patch` import、`upsert` 的 outgoing 计算、注释），无越界改动。
- 构建：`pnpm install --frozen-lockfile` → `pnpm --filter @bilimind/web spa` → `pnpm --filter @bilimind/web build`（`dist/main.cjs` 4786 KB）；`pnpm typecheck` 6 包 Done。

### 8.2 复验结果（verified）

| 检查 | 命令 / 位置 | 结果 |
|---|---|---|
| 浏览器缺陷探针 | `node apps/web/test/e2e-m3a-defects.mjs`（日志 `docs/qa/m3a-evidence/defects/d5-recheck-defects-run.txt`） | **FIXED D-5** `… subject_id=true pinned=true`；其余 8 个缺陷探针仍 DEFECT（未受影响）；D-1e 仍 FIXED |
| API 守卫 | `apps/web/test/m3a-acceptance.test.ts`（`vitest run`） | **8/8 通过**（原 `it.fails` 已改为普通用例）；守卫用 `editFields(staleOnDeviceB, moveToCourse)`（SPA 的 `row-patch.ts`）算出 B 实际发送的 payload，断言其为 `{id, created_at, subject_id}`（不含 `pinned`），PATCH 后行仍 `{pinned: true, subject_id: course}` |
| 浏览器 E2E | `BILIMIND_E2E_STRICT=1 node apps/web/test/e2e-m3a.mjs`（日志 `docs/qa/m3a-evidence/e2e-m3a-run.txt`） | **112/112 PASS**，exit 0；新增检查 `AC-DATA-03 a stale device's row-menu move keeps the pin the other device just set` PASS（截图 93） |
| companion 单测 | `pnpm --filter @bilimind/companion test` | 8 files · **220 passed**（含 `row-patch.test.ts` 的 6 个，含 D-5 序列） |
| web 套件 | `pnpm --filter @bilimind/web test` | 6 files · **73 passed** \| 4 expected fail（77；4 个 expected fail 属 DEV-54 m3b 守卫） |
| 类型检查 | `pnpm typecheck` | 6 包 Done |

回归面：PR #38 只改 SPA overlay 的 `upsert` outgoing payload 与 outbox 回放内容；新行仍整行 POST、显式 `null`/`false` 仍发送、无调用方依赖整行语义（`row-patch.test.ts` 覆盖）。`e2e-m3a` 全量 112 项与 companion 220 项证明既有语义未回归。

### 8.3 守卫变更说明（为何不是简单翻转 `it.fails`）

首轮 `it.fails('DATA-03 guard: …')` 直接 PATCH 旧整行 `{...staleOnDeviceB, subject_id}`；服务端 `PATCH` 本身就按字段覆盖，旧整行仍带 `pinned: false`，故仅翻转标记不会转绿。复验改动：
- `apps/web/test/m3a-acceptance.test.ts`：守卫改为 `it('DATA-03 guard: … with the field-level payload the SPA sends')`，payload 由 SPA 同源的 `editFields`（`apps/companion/overlay/app/companion/row-patch.ts` → `merged/`）计算；断言未削弱（仍断言最终行 `{pinned: true, subject_id}`，并新增 payload 必须是字段级、不得含 `pinned`）。原「field-level PATCH 合并不丢字段；原始整行 PATCH 会覆盖」用例保留，标题与注释更正为服务端语义（SPA 已不再发整行）。
- `apps/web/test/e2e-m3a.mjs`：AC-DATA-03 段新增真实双浏览器 context 的行级冲突检查（A `Pin to the top` → B 旧行 `Move to… → 课程` → 服务端 `{subject_id=true, pinned=true}`），把 PR #38 的 SPA 路径纳入将接入 `web smoke` 的 E2E 套件。

### 8.4 残余与 AC-DATA-03 判定

- **残余事实（verified）**：同一字段并发编辑仍是后写覆盖：`updateRow` 为 `{...row, ...fields}`（`apps/companion/overlay/shell/src/api/rows.ts:209-216`），无版本校验/ETag，客户端无冲突提示或冲突恢复 UI；离线/旧副本对同一字段的显式写入按到达顺序生效。`api-m3a` 保留的原始整行 PATCH 用例演示了服务端无版本保护。文档正文/白板走 Yjs CRDT，不受影响。
- **影响判断**：严格按 AC-DATA-03「冲突按明确定义策略处理且结果可见、可恢复，不静默覆盖」，该残余仍不满足「可见/可恢复/不静默覆盖」——例如两设备同时改同一笔记标题，后到者胜，先到值无提示丢失（可手动重做恢复）。但单用户两设备场景下，行字段均为离散元数据操作（标题/置顶/移动/状态），发生概率低、损失限于单个字段值；D-5 修复已消除最常见的「改不同字段互相覆盖」类别。**判定：AC-DATA-03 保持「部分通过」**，直到 @wire 口径裁定或补齐冲突处理。
- **建议路由**：先 @wire 裁定口径（推荐：把「文档 CRDT 合并 + 行字段字段级合并 + 同字段后写胜」定为已定义策略，明确单人场景同字段覆盖的恢复方式=重新操作，并同步更新 `docs/architecture/self-hosted-web.md:137`）；若 @wire 要求严格「冲突可见、可恢复」，再立 @valve（`updated_at`/版本前置条件 → 409）+ @palette（冲突提示：重载/覆盖选择）子项。不建议在口径未定前直接改服务端契约。
- **终验收敛（2026-12-25，main `658ce19` + 本 PR）**：DEV-76 / R4 裁定（`docs/product/m3a-ac-rulings.md` §9，Operator 已接受；PR #56 `9343d11` 已合入 main）接受「文档 Yjs CRDT 合并 + 行字段字段级合并 + 同字段到达序后写胜（重新操作恢复）」为 AC-DATA-03 的定义策略。本报告按 §9.7 判据 1–6 逐条核对（全部满足），并在 `m3a-acceptance.test.ts` 新增 `R4-3`..`R4-6` 四条 API 断言；**AC-DATA-03 由「部分通过」改为「通过（R4 口径）」**（§12.3）。上文首轮残余事实保留为历史记录。

## 9. R1 复验记录（DEV-73 / PR #44，2026-12-24）

### 9.1 复验对象与验证树

- **PR #44**：https://github.com/Self-Command/desktop/pull/44，分支 `agent/palette/647a2d9745bd`。**验证提交 `1f5ac03`**（基 `0ed4e8d`）：`git diff --name-status origin/main...1f5ac03` 14 个文件全部为新增（`A`），全部位于 `apps/companion/overlay/`；`git diff origin/main -- apps/companion/exported` 为空。**复验期间 head 前进到 `459ba4d`**（= `1f5ac03` + `Merge branch 'main'` `d753621`）：`git diff 1f5ac03 459ba4d -- apps/companion/overlay/app/companion/board apps/companion/overlay/app/companion/export apps/companion/overlay/app/components/board apps/companion/overlay/i18n` 为空（受审产品代码逐字节相同）；CI（`459ba4d`）PR title lint / web smoke (ubuntu) / test (ubuntu) / test (windows) 4/4 SUCCESS（读取，未等待）。**PR #44 复验后 head 前进至 `aa2872e`（= `459ba4d` + 合入 main `bd13968`），于 2026-12-24T13:40:43Z squash 合入 main @ `308f43b`**（父 `bd13968`；14 文件 +3149、全部在 `apps/companion/overlay/`、`exported/` 0 改动；`308f43b` 树与 `aa2872e` 一致，与 `459ba4d` 的 14 个 overlay 文件逐字节一致，即受审产品代码原样合入）。
- **验证树（本地，未推送）**：main `51b0ab1` + PR #44 `1f5ac03` + PR #38 `6dd30cc` + PR #39 `4c8cca6` + 本 PR（扩展后的 `e2e-m3a.mjs`、本报告与证据）；未含 PR #40 及之后的 main 提交。`pnpm --filter @bilimind/web spa && pnpm --filter @bilimind/web build`（`dist/main.cjs` 4793 KB）后实跑。
- **只读/测试边界**：本轮未改 `apps/companion/overlay/**` 或任何产品代码；改动仅为 `apps/web/test/e2e-m3a.mjs`（在 PR #30 最新版基础上新增 25 项；保留 D-1 轮次加入的 `ownOrigins` 修复）与本报告/证据。`e2e-m3a-defects.mjs` 未改，其 D-3 断言原样由 DEFECT 转 FIXED。

### 9.2 §7.7 十二条判据逐条结果（verified）

| # | 判据 | 结果 | 证据（e2e-m3a 检查名 / 观测） |
|---|---|---|---|
| 1 | 桌面 1280×800 工具条含官方 11 个 + highlighter + line；官方标签、快捷键与相对顺序不变 | PASS | 1440×900 与 1280×800 两个 context：工具序列 `select,sticky,shape,connector,line,pen,highlighter,text,frame,page,mind,image,ai`（13 项）；过滤新工具后与官方 11 项顺序逐一相等；官方标签逐一相等（`Select (V)`…`Map the topics`），新标签 `Highlighter (H)` / `Line` 与提示来自 `board` i18n、无原始 key；快捷键 v/s/r/l/p/t/f/m/i 仍选原工具、h→highlighter |
| 2 | 手机 390×844 底栏仍官方 5 项；经 More 可选并使用 highlighter 与 line | PASS | 底栏 `select,sticky,pen,text,mind,ai,more`；More sheet 含 `highlighter`/`line`；选中后分别画出 `highlight=true/#ffd447/18` 与 `noArrow=true` connector，sheet 选中即关闭 |
| 3 | highlighter 拖拽 → strokes +1、笔迹可见、半透明、宽度明显大于 Pen Marker | PASS | 新 stroke `{highlight:true,color:'#ffd447',size:18}`；画布像素 `(255,211,70,α87)` = `#ffd447` @ α0.34（Leafer canvas 为透明层，下方网格可见）；存储尺寸比 18/7=2.57，渲染宽度 12px vs 4px |
| 4 | 一次 Undo 撤销该笔迹、Redo 恢复；Eraser 擦过消失（strokes 数不变、erased+1） | PASS | undo `1→0`、redo `0→1` 且同 stroke id；擦除后 `erased=[hl1]`、`strokes` 仍 2、原位置列像素 α0 |
| 5 | 刷新、重登、重启后笔迹仍在（位置/颜色/宽度）；PNG 与 PDF 导出包含 | PASS | 刷新后 `highlight=true,color=#ffd447,size=18,moved={dx:60,dy:30}`、中点像素 α87；新 context 重登同；`restartHost()` 后新 context 文档同；PNG 与 PDF（均 1040×1163）各含 12,911 / 12,839 个高光混色像素，且前后导出差异框 `[186,554,604,111]` 覆盖随后新增的直线 |
| 6 | Select 可点选/框选并移动笔迹；移动后刷新仍在 | PASS | 点选与框选均出现 `.bsel`；拖动后 `moved={dx:60,dy:30}`、新位置 α87、旧位置 α0；刷新后同上 |
| 7 | line 从空白 A→B 为直线段、末端无箭头；对照 Arrow 有箭头 | PASS | `noArrow=true`；端点前 10px 列扫描：line 覆盖 2px / α面积 2.00，arrow 覆盖 10px / α面积 8.50（11px 箭头） |
| 8 | 对象 A→B 两端吸附；移动 A 直线跟随 | PASS | `{from:{id:L},to:{id:R},noArrow:true}`；移动 L（`-260,220→-220,240`）后连接仍指向 L/R，新中点列像素 α255 |
| 9 | Line 可删除、复制；Undo/Redo；刷新/重启仍在；PNG/PDF 包含 | PASS | Duplicate 后 connector 3→4、`noArrow` 3 个（副本保持无箭头）；Delete→3、Undo→4、Redo→3；删除原直线后文档无该 id、Undo 恢复且 `noArrow=true`；刷新/重启后三条线均在；PNG/PDF 差异框覆盖新增直线 |
| 10 | 既有 Arrow 仍画箭头；`BILIMIND_E2E_STRICT=1 node apps/web/test/e2e-m3a.mjs` 既有 111 项全 PASS（含三条既有白板检查）；扩展覆盖 1–9 | PASS | strict **137/137 PASS**，exit 0（既有 111 项 + D-5 1 项 + R1 25 项）；既有白板用例与 Arrow 像素检查均通过 |
| 11 | `git diff main -- apps/companion/exported` 为空；`e2e-m3a` 零外部请求保持通过 | PASS | `exported` diff 0 行；e2e 末尾 `no page made a request to any host other than the self-hosted instance` PASS；PR #44 新增 14 文件 grep 无 `fetch(`/XHR/WebSocket/sendBeacon/http(s)/analytics/telemetry 命中 |
| 12 | `e2e-m3a-defects.mjs` D-3 由 DEFECT 转 FIXED | PASS | `FIXED D-3 the board toolbar offers a highlighter tool and a straight line tool … tools=select,sticky,shape,connector,line,pen,highlighter,text,frame,page,mind,image,ai`（日志 `docs/qa/m3a-evidence/dev-73/defects-run.txt`） |

**附加护栏（§7.4 G1–G4 / §7.6）**：官方 11 工具相对顺序/标签/快捷键已由上述检查与 PR #44 对照 `exported/` 的 diff 确认未改（控制器键位仅新增 `h`；工具条仅新增两项，其余标签硬编码原样）；手机底栏未改。**旧白板兼容（G3）**：注入不含 `highlight`/`noArrow` 的遗留 Yjs 文档（`legacy-stroke` + `legacy-arrow`）打开后，笔迹为不透明普通墨色（像素 `31,28,23,α255`）、连接线仍画箭头（端点前 10px 宽 9px）、PNG 导出 3,125B 成功，字段缺省无迁移。**i18n**：7 个 locale 的 `board.json` 均为合法 JSON 且 `highlighter/line/highlighterHint/lineHint` 4 键齐全（en/es/fr/pt/ru/tr/uz）。

### 9.3 其他命令结果（verified，本地验证树）

| 检查 | 结果 |
|---|---|
| `pnpm typecheck` | 6 包全部 Done（packages/core、engine、player、apps/companion、cli、web） |
| `pnpm --filter @bilimind/companion test` | 9 files · **227 passed** |
| `pnpm --filter @bilimind/web test` | 7 files · **86 passed** \| 1 expected fail（87） |
| `BILIMIND_E2E_STRICT=1 node apps/web/test/e2e-m3a.mjs` | **137 PASS / 0 FAIL / exit 0**（日志 `docs/qa/m3a-evidence/dev-73/e2e-m3a-run.txt`） |
| `node apps/web/test/e2e-m3a-defects.mjs` | 6 DEFECT（D-1a/b/c/d、D-2、D-7；本树未含 PR #40）· 4 FIXED（D-1e、**D-3**、D-4、D-5）· exit 1（设计如此；日志 `docs/qa/m3a-evidence/dev-73/defects-run.txt`） |
| 依赖隔离跑（早一轮脚本：main `51b0ab1` + PR #44 + 本 PR，无 PR #38/#39） | 135 PASS / 1 FAIL；唯一 FAIL 为依赖 PR #38 的 AC-DATA-03 行级检查（`subject_id=true pinned=false`）；该轮 23 项 R1 检查 0 失败（随后新增的 1280×800 与旧文档 2 项在验证树上 PASS） |

### 9.4 结论与遗留

- **R1 结论**：§7.7 十二条判据全部满足，PR #44 的 D-3 修复成立；**AC-BRD-01 判定由「部分通过」改为「通过」**（R1 复验时点矩阵计数 **20 通过 / 4 部分通过 / 0 失败 / 0 unknown**；此后 D-7 / O-2 复验使计数变为 21 / 3，见 §10；D-2 复验后为 22 / 2，见 §11）。M3-A 门槛仍未达成，R1 时点剩余 3 条部分通过为 AC-NOTE-06（O-1）、AC-NOTE-09（D-2）、AC-DATA-03（D-5 残余）；D-2 复验后 AC-NOTE-09 转通过。
- **待合并顺序**：PR #44 已于 2026-12-24T13:40:43Z 合入 main @ `308f43b`，PR #49 已于 2026-12-24T14:12:20Z 合入 `e9c1c06`（见 §7）；PR #30 待 PR #38/#39/#40/#47 入 main 后再 update-branch 并跑 strict 门禁。PR #44 的 CI 4/4 SUCCESS 为读取结果（未等待）。
- **未覆盖/边界（unknown）**：真机触控笔压力下的高亮笔宽度（本轮以鼠标/合成指针验证；代码与 Pen 共用 `pressureOf`）；暗色主题的视觉对比度仅代码对照（`paint()` 不改变高亮 hex、alpha 0.34 同值），未做像素级可读性判定；U-1/U-3/U-4 同 §5。

## 10. D-7 / O-2 复验记录（DEV-71 / PR #47，2026-12-24）

### 10.1 复验对象与构建

- **修复 PR**：PR #47（分支 `agent/palette/dev-71-board-ai-retry-and-starter-root`，head `b35cf6f`，基 `51b0ab1`）：新增 4 个 overlay 文件 `apps/companion/overlay/app/components/board/AiPopover.vue`、`apps/companion/overlay/app/companion/board/{ops,templates,starter-root}.ts` 与 1 个测试 `apps/companion/test/starter-root.test.ts`；`exported/` 0 改动（`git diff` 与 exported 原文件的差异仅限本单两处行为）。
- **基线差异**：复验时远端 main 为 `bd13968`；`git diff --stat 51b0ab1..bd13968` 仅涉及 `overlay/shell/src/api/{handler,notifications,planner,store,zone}.ts`、`companion/test/zone.test.ts`、`web/test/reminders-notifications.test.ts`（DEV-62 / DEV-77），未触碰 `components/board` 或 `companion/board/*`；GitHub 报告 PR #47 `MERGEABLE`。
- **本地构建**（PR #47 分支 `b35cf6f`）：`pnpm install --frozen-lockfile` → `pnpm --filter @bilimind/web spa` → `pnpm --filter @bilimind/web build`（`dist/main.cjs` 4788 KB）；e2e 脚本取自本 PR 的 `5c3d6fc`（R1 的 25 项扩展之前），首轮原样使用，随后本次提交在 `e2e-m3a.mjs` 增加/收紧 D-7 / O-2 检查（§10.3）。

### 10.2 复验结果（verified）

| 检查 | 命令 / 位置 | 结果 |
|---|---|---|
| 缺陷探针（D-7） | `node apps/web/test/e2e-m3a-defects.mjs`（日志 `docs/qa/m3a-evidence/verify/dev71/defects-run.txt`） | **`FIXED D-7 a failed board AI call offers a retry control in the same popover  errorSeen=true retryButtons=1`**；共 2 FIXED（D-1e、D-7）+ 8 DEFECT（D-1a/b/c/d、D-2、D-3、D-4、D-5；分别为 PR #40 / #39 / #38、DEV-70、DEV-73 的修复范围，不在 PR #47 分支基线）；exit 1（设计如此） |
| 浏览器 E2E（首轮，原样脚本 `5c3d6fc`） | `BILIMIND_E2E_STRICT=1 node apps/web/test/e2e-m3a.mjs`（112 项） | **111 PASS · 1 FAIL**；唯一 FAIL：`AC-DATA-03 a stale device's row-menu move keeps the pin the other device just set  subject_id=true pinned=false`（DEV-67 / PR #38 范围，不计入 DEV-71） |
| 浏览器 E2E（本次提交，113 项） | 同上（日志 `docs/qa/m3a-evidence/verify/dev71/e2e-m3a-run.txt`） | **112 PASS · 1 FAIL**；唯一 FAIL 仍为上述 AC-DATA-03 旧行 PATCH 检查；AC-BRD-07 四项全 PASS：`mind=8 mapCalls=1 … roots=1`、`a failed board AI call states the reason`、`Try again in the failed popover maps the topics in place and keeps one tree  retryButtons=1 retried=true roots=1`、`retrying after the failure maps the topics` |
| 专项浏览器探针（原地重试 + O-2 状态核对） | 一次性脚本（PR #47 构建；输出 `docs/qa/m3a-evidence/verify/dev71/focused-retry-o2-probe.txt`） | **6/6 PASS**（见下） |
| companion 单测（PR #47） | `pnpm --filter @bilimind/companion test` | 8 files · **226 passed**；其中 `apps/companion/test/starter-root.test.ts` **10/10 通过** |
| 类型检查 | `pnpm --filter @bilimind/companion typecheck`；`pnpm --filter @bilimind/web typecheck` | 均 exit 0 |

专项浏览器探针（PR #47 构建 + fake provider；证据 `docs/qa/m3a-evidence/verify/dev71/`）：

1. `O-2 precondition`：课程内新建 `source: made`、无模板白板（标题 `Biology map`）首次打开 → `mind=1 roots=1 root=["Biology map"] starterMarked=true`（截图 `dev71-00-starter-placeholder.png`）。
2. `D-7`：provider 500 时失败态 → `errorSeen=true alert=1 retryButtons=1 retryAct=1 focus=retry-map buttons=["","Try again"]`（截图 `dev71-01-D-7-error-try-again.png`）。
3. 失败后白板未变：`mind=1 roots=1 root=["Biology map"]`（未产生第二棵树）。
4. 点击同 popover 的 `Try again`（不关闭、不重开）→ `recovered=true mapCalls=1`（popover 文案 `Mapped Learning how to learn · 7 ideas from 6 topics…`）。
5. 映射后文档：`mind=8 roots=1 root=["Learning how to learn"] source=Learning how to learn placeholderGone=true starterMarked=false`（占位 root 被替换、`starter_root` 标记清除；截图 `dev71-02-O-2-one-tree.png`）。
6. 再次失败 → 同 popover 重试 → `errorSeen=true retryButtons=1 recovered=true mind=8 roots=1 root=["Learning how to learn"]`（仍一棵树）。

**AC-DATA-03 单列**：本轮 `e2e-m3a.mjs` 的 `FAIL AC-DATA-03 a stale device's row-menu move keeps the pin the other device just set  subject_id=true pinned=false` 属 DEV-67（PR #38 `6dd30cc`）的范围；PR #47 分支基于 `51b0ab1`，不含 PR #38，且 PR #47 未改 SPA 行更新路径。该结果与首轮一致，不计入 DEV-71。

### 10.3 回归守卫变更说明

- `apps/web/test/e2e-m3a.mjs`：
  - 收紧首张 AI map 检查 `AC-BRD-07 the board AI writes the course map as editable mind nodes and saves them`：除原有断言外，要求 `roots === 1` 且节点中不含占位文本 `Biology map`（PR #47 之前的 `roots=2` 会在此处为红）。
  - 新增 `AC-BRD-07 Try again in the failed popover maps the topics in place and keeps one tree`：失败态下点击 popover 内重试控件（不关闭重开），断言映射完成且 `roots=1`、root 为课程标题、占位文本消失；截图 `docs/qa/m3a-evidence/88-board-ai-retried.png`。
- `apps/web/test/e2e-m3a-defects.mjs`：未改动（D-7 探针从 DEFECT 转 FIXED）。
- 依赖说明：新增/收紧的两条检查依赖 PR #47；PR #47 合入 main 前，PR #30 套件在 AC-BRD-07 这两处为红（与 §7.1 的依赖顺序一致）。R1 的 25 项检查依赖 PR #44（已于 2026-12-24T13:40:43Z 合入 main @ `308f43b`），三者互不冲突（本提交时 PR #30 为 137 + 1 = 138 项；D-2 复验再增 1 项入口检查，当前 139 项，见 §11）。

### 10.4 判定与关闭结论

- **D-7（P3）**：**已修复并复验成立**——失败原因（`role="alert"`）与同 popover 内 `Try again` 同时可见；点击重试复用同一 `map(scope)` 并成功；再次失败/重试路径同样通过；`e2e-m3a` 原「retrying after the failure maps」保持 PASS。
- **O-2（P3）**：**已修复并复验成立**——课程内无模板白板的占位 root 在首次映射时被替换为课程 root（`roots=1`、占位文本消失、标记清除）；被编辑/已有子节点/模板/seeded 白板不替换（`starter-root.test.ts` 10 例）；单步 Undo 恢复占位 root（单测覆盖）。
- **AC-BRD-07（P0）**：由「部分通过」转 **「通过」**（D-7 / O-2 复验时点矩阵计数：通过 21 · 部分通过 3 · 失败 0 · unknown 0；D-2 复验后为 22 / 2，见 §11）。
- **DEV-71 关闭结论**：**可关闭**——本单 Outcome 1（D-7）与 Outcome 2（O-2）均已修复并经 @filter 复验，回归守卫已落盘（PR #47 的 `starter-root.test.ts` 与本 PR 的 `e2e-m3a.mjs` 两条 AC-BRD-07 检查）。合并前 main 仍含 D-7 / O-2，PR #47 由 Operator 合并。

## 11. D-2 复验记录（DEV-70 / PR #49，2026-12-24）

### 11.1 复验对象与验证树

- **修复 PR**：PR #49（分支 `agent/palette/dev-70-from-notion-import`，head `f421ef5`；提交 `a6af4aa` 修复 + `5dc7e65` 合并 `origin/main` `d753621` + `f421ef5` 同 id 重复页去重）。9 个文件全部在 `apps/companion/overlay/` 与 `apps/companion/test/`：`overlay/app/pages/app/notion.vue`、`overlay/shell/src/api/imports/notion.ts`、`overlay/shell/src/api/handler.ts`、`overlay/shell/src/api/proof/signals.ts`、`overlay/shell/src/api/rules.ts`、`overlay/app/components/companion/today/Changes.vue`、`overlay/app/companion/imports/markdown.ts`、`overlay/app/composables/useMarkdown.ts`、`companion/test/notion-import.test.ts`；`git diff --name-only origin/main...f421ef5 -- apps/companion/exported` 为空。**复验时点 GitHub 状态为 OPEN、未合入 main**（当时 main `bd13968` 的树无 `notion.vue` 与 `/companion/imports/notion` 路由；`d753621` 只是分支合入的 main 基点，不是合入目标）；**PR #49 已于 2026-12-24T14:12:20Z 合入 main @ `e9c1c06`**（先 update-branch 将 `55ffa49` 合入分支 → head `42aaddd`，再 squash；`e9c1c06` 相对 `55ffa49` 为 9 文件 +1533/−4、`exported/` 0 改动；squash 树与 `42aaddd` 完全一致，其中 8 个文件与复验 head `f421ef5` 逐字节一致，`handler.ts` 的 2 行差异来自 main `55ffa49` 的 DEV-72 `topic_id`，非 PR #49 改动）。
- **隔离验证树 `verify/d-2`（本地，未推送）**：PR #49 `f421ef5` + 合并本 PR `5c3d6fc`（仅 QA 测试/报告/证据，与产品代码无交集，合并无冲突）；`pnpm install --frozen-lockfile` → `pnpm --filter @bilimind/web spa` → `pnpm --filter @bilimind/web build`（`dist/main.cjs` 4813 KB）。
- **全量集成验证树 `verify/d-2-integrated`（本地，未推送）**：本 PR `937a789` + 本次提交（`e2e-m3a.mjs` D-2 入口检查） + PR #49 `f421ef5` + PR #40 `acacec8` + PR #38 `2079429` + PR #39 `76fb997` + PR #44 `459ba4d` + PR #47 `b35cf6f`。合并仅 `apps/companion/overlay/shell/src/api/handler.ts` 一处冲突（PR #40 与 PR #49 同改该文件）：解决为同时保留 `if (method === 'POST' && path === '/companion/items/upload') return uploadItem(req, origin)`、`if (method === 'POST' && path === '/companion/imports/notion') return notionZip(req)` 与 `answer(..., origin = ORIGIN)`，并保留 PR #49 的 `notionZip` 函数与 import；其余 7 个分支自动合并。`pnpm --filter @bilimind/web spa` → `pnpm --filter @bilimind/web build`（`dist/main.cjs` 4816 KB）。该树为当前所有已复验修复的并集态，用于确认 D-2 与其他修复并存时无回归。
- **只读/测试边界**：本轮未改 `apps/companion/overlay/**`、`exported/` 或任何产品代码；改动仅为 `apps/web/test/e2e-m3a.mjs`（新增 1 项 AC-NOTE-09 入口检查）、本报告与 `docs/qa/m3a-evidence/verify/d2/` 证据。`e2e-m3a-defects.mjs` 未改，D-2 探针原样由 DEFECT 转 FIXED。

### 11.2 复验结果（verified）

| 检查 | 命令 / 位置 | 结果 |
|---|---|---|
| 缺陷探针（隔离树，PR #49 单独） | `node apps/web/test/e2e-m3a-defects.mjs`（日志 `docs/qa/m3a-evidence/verify/d2/d2-isolated-defects-run.txt`） | **`FIXED D-2 the Notes "From Notion" entry opens a real import screen, not the "Nothing here" fallback  url=http://127.0.0.1:<port>/app/notion text="Bring in your Notion · BiliMind …"`**；其余保持原状：**8 DEFECT**（D-1a/b/c/d、D-3、D-4、D-5、D-7）+ 2 FIXED（D-1e、D-2）· exit 1（设计如此） |
| 缺陷探针（全量集成树） | 同上（日志 `docs/qa/m3a-evidence/verify/d2/d2-integrated-defects-run.txt`） | **10 FIXED · 0 DEFECT · exit 0**（D-1a/b/c/d/e、D-2、D-3、D-4、D-5、D-7 全部转 FIXED） |
| 独立浏览器导入流程（25 项） | 一次性脚本对 built `dist/main.cjs` 实跑（日志 `docs/qa/m3a-evidence/verify/d2/verify-run.txt`；截图 `verify/d2/d2-*.png`） | **25/25 PASS**（PR #49 单独构建上、含 PR #40/#38/#39 的中间树与全量集成树上均 25/25；明细见 §11.3） |
| 浏览器 E2E（全量集成树） | `BILIMIND_E2E_STRICT=1 node apps/web/test/e2e-m3a.mjs`（日志 `docs/qa/m3a-evidence/verify/d2/e2e-m3a-run.txt`） | **139 PASS · 0 FAIL · 0 SKIP · exit 0**；新增检查 `AC-NOTE-09 Notes "From Notion" opens the real import screen, not the not-found fallback` PASS（`http://127.0.0.1:<port>/app/notion`） |
| companion 单测 | `pnpm --filter @bilimind/companion test` | 11 files · **246 passed**（含 PR #49 新增 `notion-import.test.ts` 7 例） |
| web 套件 | `pnpm --filter @bilimind/web test` | 7 files · **90 passed \| 1 expected fail**（91） |
| 类型检查 | `pnpm --filter @bilimind/companion typecheck`；`pnpm --filter @bilimind/web typecheck` | 均 exit 0 |

### 11.3 R3b 判定与独立导入流程明细

- **AC-NOTE-09 通过条件（DEV-68 R3b §4.4）逐条核对**：导出面（docx / Markdown / 纯文本 / 打印/PDF 与页面一致）在首轮已验证，本轮 e2e 4 项导出检查全 PASS；导入面——上传 md/docx/图片为附件项、HTML/SVG 422 明确拒绝（D-1 复验已验，`api-m3a`「uploads readable/refuse html」保持通过）；附件打开/下载同源（D-1 已复验修复）；**「From Notion」入口可达且不落 404/空白页并产生可打开的导入结果**——本轮 D-2 探针、e2e 新增检查与独立 25 项流程均验证。R3b 不要求 Word/Markdown/HTML → 可编辑页面转换，也不把 HTML/SVG 422 记为缺陷。**判定：AC-NOTE-09 由「部分通过」改为「通过」，备注「导入口径见 R3b，Operator 已确认（DEV-70 评论 `01a2a853`，2026-12-24T13:52:28Z；@trigger 于 2026-12-24T14:22:43Z 记录生效）」**（与 R3b §4.4「Operator 待确认期间：D-1 / D-2 修复并复验通过后，可记通过」一致；Operator 确认后按 R3b 口径记「通过」，判定与计数不变）。
- **独立 25 项流程实测（verified；fixture 为 Notion「Markdown & CSV」格式 zip：`Root page <32hex>.md` + 嵌套 `Child page <32hex>.md` + 作业表 `Assignments <32hex>.csv`（2 条有日期、1 条无日期）+ 非作业表 `Reading list <32hex>.csv`；课程 zip：1 页 + 1 作业表）**：
  1. `GET /companion/imports/notion` → 200 `{available:false, connected:false, workspace:null}`；`POST /connect`、`GET /pages` → 503 明示未配置。
  2. `/app/notes` → `New note` → `From Notion` → `/app/notion`；标题 `Bring in your Notion`、`Choose the .zip` 存在、步骤含 `Markdown & CSV`、`Goes in` 默认 My notes、页面选择器门 `#notion-pick` 不存在、无 `Nothing here.`；浏览器标题 `Bring in your Notion · BiliMind`（截图 `d2-notion-page.png`）。
  3. 选 zip 导入 → 结果 `2 pages are in My notes. 2 deadlines are waiting on Today.`（+ `Open My notes` / `Check the deadlines`，截图 `d2-import-result.png`）；`items?source=import` 2 条真实 page（root + 嵌套 child，`child.parent_id = root.id`，`subject_id=null`）；`signals?channel=import` 1 条 pending 含 2 facts；确认前 `/companion/deadlines` 无这两条。
  4. 导入页面出现在 Notes 列表；打开 root 页渲染 Markdown（heading/`<strong>bold</strong>`/列表）；原始 HTML `<script>window.__xss=1</script>` 作为纯文本显示、DOM 无 script 且 `window.__xss` 未定义（截图 `d2-imported-page.png`）；刷新后仍在；child 页可打开并渲染链接 `<a href="https://example.org/r">`（`rel` 安全属性）。
  5. Today（`/app`）出现 `From an import` 信号与 `Lab 4: joins`、`Midterm`（截图 `d2-today-import-signal.png`）；点 `Add to a course` 选现有课程 → deadline 落库 `{title: Lab 4: joins, kind: lab, subject_id: 课程}`（未确认进入日历仅确认后才生成，与官方「none is added until you say so」一致）。
  6. 课程页 `New` → `From Notion…` → `/app/notion?subject=<course id>` 且 `Goes in` 预选该课程（截图 `d2-course-notion-prefill.png`）；导入课程 zip → 结果 `1 page is in Learning how to learn. 1 deadline is waiting on Today.`（截图 `d2-course-import-result.png`）；课程页行 `subject_id=course`，打开渲染正文。
  7. 再次导入同一 zip → `Those pages were already here.`，item 总数不变（幂等）。
  8. 全程控制台错误 0、未捕获页面错误 0、除本机 host 外 HTTP(S) 请求 0。
- **回归守卫**：`e2e-m3a.mjs` 新增 1 项（见 §1 D-2 复验与 §11.1）；PR #49 自带 `apps/companion/test/notion-import.test.ts` 7 例覆盖服务端导入逻辑（另覆盖 Obsidian vault、非法 zip/未知课程/空 zip 422、重复导入与删除后不复活）；`e2e-m3a-defects.mjs` D-2 探针保留为缺陷回归探针（未接入 CI）。

### 11.4 边界与未覆盖

- **页面选择器门（Notion OAuth）**：本实例未配置 Notion app（`available:false`），按官方条件整段隐藏；`/connect`、`/pages`、`POST /pages` 返回 503 明示「Notion sign-in is not set up on this instance. Use the export .zip instead.」。该门的真实 Notion 授权/选页流程未执行（需 `NOTION_CLIENT_ID` 与 OAuth 回调，不属本单范围；R3b 只要求「From Notion」可达并产生可打开的导入结果，已由 zip 门验证）。
- **导出 zip 样本**：本轮使用按 Notion「Markdown & CSV」格式构造的 fixture（含 32 位 id 后缀、子页嵌套、作业/非作业 CSV），未拿真实 Notion 账号导出的 zip 实跑；与 `notion-import.test.ts` 的 Obsidian vault 用例互补。附件不导入（Notion 导出第 2 步关闭 files/images），图片 Markdown 按官方渲染器降级为链接、不抓取外链，故与 D-1 的 `file_url`/cookie 链路无关。
- **规模上限**：服务端限制（500 页 / 2000 行 CSV / 50 facts / 200 MB 等常量）走代码对照，未做巨型 zip 压测。

### 11.5 附带观察：`e2e-m1.mjs`「Local logs lists real events」时序竞争（测试侧，非本单引入）

- **定位**：`apps/web/test/e2e-m1.mjs:149-151` 等 `Local logs` 标题出现后立即读 `pageA.locator('main').innerText()`；而 `LocalLogs.vue` 挂载时 `loading=true` 先渲染骨架屏（`v-if="loading"`），事件列表要等 `GET /api/logs` 返回后才渲染（`v-else` 分支）。标题是静态的、不是数据就绪信号。
- **复现（verified，一次性脚本在 PR #49 构建上实跑；非仓库文件）**：当前测试写法（标题后立即读 `main`）无延迟 8 次中 **1 次 FAIL**（读到加载骨架、无 `Server started/Sign-in/Failed`）；给 `/api/logs` 加 1200 ms 延迟（模拟慢机/CI）**必 FAIL**；同样 1200 ms 延迟下，先等日志列表行（`main ul > li`）再读文本则 **PASS**。
- **结论**：测试侧缺失等待信号，**不是产品缺陷**，与 D-2 无关（PR #49 未改 `e2e-m1.mjs` 与 `LocalLogs.vue`；该测试自 M1 即存在）。**建议另立单**（P3、仅测试、@filter lane）：把标题等待后的即时读取改为先 `await pageA.locator('main ul > li').first().waitFor({ timeout: 15_000 })` 再读 `main`；一行等待即可消除竞争，无需 sleep。

## 12. 终验记录（main `658ce19` + 本 PR，2026-12-25）

### 12.1 终验对象与结果

- **被验 SHA**：main `658ce19`（`ci(web): strict-skip M2/M3 browser e2e; gate m2-nonchat-ai (DEV-61) (#31)`，2026-12-24T15:51Z），合并本 PR 分支 `agent/filter/dev-53-m3a-acceptance`（非 force；合并提交见 PR head）。本 PR 仅改 `apps/web/test/` 与 `docs/qa/`，`exported/` 0 改动。
- **本地构建**：`pnpm install --frozen-lockfile` → `pnpm --filter @bilimind/web spa` → `pnpm --filter @bilimind/web build`（`dist/main.cjs` 4823 KB）。
- **结果**（日志位于 `docs/qa/m3a-evidence/final-main/`）：

| 检查 | 命令 | 结果 |
|---|---|---|
| API 级守卫 | `pnpm --filter @bilimind/web exec vitest run test/m3a-acceptance.test.ts` | **1 file · 13 passed (13)**（9 原有 + 4 条 R4 新增；`api-m3a-run.txt`） |
| web 全套件 | `TZ=UTC pnpm --filter @bilimind/web test` | **7 files · 100 passed (100)**（`TZ=UTC` 与 CI runner 一致；本机非 UTC 见 §12.5） |
| 浏览器 E2E（M3-A） | `BILIMIND_E2E_STRICT=1 node apps/web/test/e2e-m3a.mjs` | **146 PASS · 0 FAIL · 0 SKIP · exit 0**（139 + R2 新增 7；`e2e-m3a-run.txt`） |
| 缺陷探针 | `node apps/web/test/e2e-m3a-defects.mjs` | **10 FIXED · 0 DEFECT · exit 0**（`defects-run.txt`） |
| 浏览器 E2E（M1） | `BILIMIND_E2E_STRICT=1 node apps/web/test/e2e-m1.mjs` | **29 PASS · 0 FAIL · exit 0**（`e2e-m1-run.txt`） |
| 浏览器 E2E（M2-A） | `BILIMIND_E2E_STRICT=1 node apps/web/test/e2e-m2a.mjs` | **44 PASS · 0 FAIL · exit 0**（`e2e-m2a-run.txt`） |
| 浏览器 E2E（M3-B） | `BILIMIND_E2E_STRICT=1 node apps/web/test/e2e-m3b.mjs` | **165 PASS · 0 FAIL · 0 XFAIL · exit 0**（`e2e-m3b-run.txt`） |
| 类型检查 | `pnpm typecheck` | 6 包全部 Done |

- **缺陷探针输出摘要（10/10 FIXED）**：`D-1a`（`file_url` 同源）、`D-1b`（Open/Download 同源）、`D-1c`（图片 `naturalWidth=120`）、`D-1d`（文件块 `href` 同源）、`D-1e`（字节可回取）、`D-2`（`/app/notion` 真实导入页）、`D-3`（tools 含 `line`/`highlighter`）、`D-4`（主题笔记缺口入口 `buttons=2 apiStatus=200 reason=null`）、`D-5`（`subject_id=true pinned=true`）、`D-7`（`errorSeen=true retryButtons=1`）。
- **XFAIL / `it.fails` 清查**：`apps/web/test/m3a-acceptance.test.ts` 0 个 `it.fails`（13/13 通过）；`apps/web/test/e2e-m3b.mjs` 0 XFAIL（165 PASS）；`e2e-m3a-defects.mjs` 全部 FIXED（10/10）。无遗留期望失败标记。

### 12.2 AC-NOTE-06 终验（R2 口径，DEV-68 §2.5 逐条核对）

| R2 判据（§2.5） | 结果 | 证据（终验实跑） |
|---|---|---|
| 经官方入口真实调用自配模型（fake provider 可） | PASS | `e2e-m3a` 全部经官方 UI 入口驱动 fake provider；`rewriteCalls` / `gapsCalls` / `mapCalls` 计数与 provider 请求记录逐次核对 |
| 生成：结果落盘为独立对象，可重开、编辑 | PASS | `AC-NOTE-06/03 an AI-drafted note is saved as a new page`；`AC-NOTE-06 the saved AI note contains the model's words and can be edited`；`AC-NOTE-06 the saved AI note is editable and saves changes`（截图 53） |
| 补全（Continue writing）：官方入口、真实模型、落新页、可重开/编辑 | PASS | 新增 3 项：`AC-NOTE-06 (R2 补全) Continue writing calls the model and saves the continuation as a new page`；`… the saved continuation is an independent page that reopens with the model's words`；`… the continuation page saves edits` |
| 改写（rewrite 指令）：官方入口、真实模型、落新页、可重开/编辑 | PASS | 新增 3 项：`AC-NOTE-06 (R2 改写) a rewrite request calls the configured model`（`rewriteCalls=1`）；`… the rewritten answer saves as an independent editable page`；`… the rewritten page reopens with the model's words` |
| 再生成：结果可再次生成 | PASS | 新增 1 项：`AC-NOTE-06 (R2 再生成) Ask again re-runs the model and renders a fresh answer`（`rewriteCalls=2`，官方 `Ask again` 按钮） |
| 局部操作：选区 Ask / Make a card / 缺口 Add callout | PASS | `AC-NOTE-02 Make a card inserts a flashcard block and a card row with both sides`；`AC-NOTE-07 adding a gap inserts a callout with its citation in the note`；选区 BubbleBar `Ask` 入口在代码层核对（`BubbleBar.vue:61-65` → `useAi().show({ quote })`），未单独浏览器执行（沿用首轮证据口径） |
| 结果可保存为独立对象、可编辑、可再生成；不要求原地改写/编辑器内 Undo | PASS（满足） | 落盘对象为 page / card / board / callout；`e2e-m3a` 截图 `54-note-ai-r2-continue-rewrite.png`；`api-m3a` chat 动作（create_page / create_cards / create_board / quiz）在线程中持久化并可恢复 |

**判定**：R2 §2.5 通过条件全部命中；**AC-NOTE-06 由「部分通过（O-1）」改为「通过（R2 口径）」**（备注：不要求原地改写/编辑器内 Undo，与 DEV-33 §5.5 / §6 原文一致）；AC-NOTE-03 备注改为「符合 R2 口径」。

### 12.3 AC-DATA-03 终验（R4 口径，DEV-76 §9.7 判据 1–6 逐条核对）

| # | 判据（§9.7） | 结果 | 证据（终验实跑） |
|---|---|---|---|
| 1 | 文档面：两设备并发编辑同一笔记/白板，双方编辑保留、刷新一致、无重复对象 | PASS | `e2e-m3a`：`AC-DATA-03 concurrent edits to the same note from two devices merge: neither edit is lost`、`… both devices show the same merged note after reload without a duplicate note`、`… concurrent edits to the same whiteboard … both stickies survive`、`… both devices recover the same merged whiteboard after reload`；`api-m3a`「page documents merge two devices' Yjs updates without loss, compact, and survive a restart」 |
| 2 | 行面不同字段：A 置顶 + B 旧行移动 → `{subject_id=课程, pinned=true}` | PASS | `e2e-m3a`：`AC-DATA-03 a stale device's row-menu move keeps the pin the other device just set  subject_id=true pinned=true`；`api-m3a`「DATA-03 guard: a concurrent pin on device A is kept when device B moves the same note with the field-level payload the SPA sends」；`defects` D-5 FIXED |
| 3 | 行面同字段：服务端仅一行无副本，字段等于后到写入值，两设备刷新/同步一致 | PASS | **新增** `api-m3a`「R4-3 same field: two devices rename one note and both converge on the last write, with one row」：两设备以 `editFields` 字段级 payload 先后写入 `Title from A` / `Title from B` → 列表仅 1 行且 `title=Title from B`，`/companion/changes` 同步结果同值，重读同值 |
| 4 | 删除 vs 旧副本：旧副本 PATCH 被拒、POST 回退 409 `This was deleted.`，行保持 tombstone 不复活，重启后仍成立 | PASS | **新增** `api-m3a`「R4-4 delete vs stale edit: a stale edit cannot resurrect a deleted note; PATCH is 404 and the POST fallback is 409」：DELETE 204 → 旧副本 PATCH 404 → 同 id POST 409 `This was deleted.`；列表无该行、`/changes` 携带 `deleted_at`；重启后仍 404 / 409 |
| 5 | 卡片时间序：乱序/重放较旧 `reviewed_at` 不覆盖较新复习，`card_reviews` 幂等 | PASS | **新增** `api-m3a`「R4-5 card order: a late older review never overwrites a newer review, and a replayed review lands once」：同 id 重放 `card_reviews` 仍 1 条；较旧复习晚到被记录（共 2 条）但卡片 `fsrs` / `due_at` / `last_review_at` 保持较新值，重读一致 |
| 6 | 课时学习时长：两设备各自计时 → `time_spent_seconds` 为两者之和 | PASS | **新增** `api-m3a`「R4-6 lesson time: study seconds from two devices are summed on the lesson progress」：设备 A 120s（`in_progress`）→ 设备 B 300s + `completed` → `time_spent_seconds=420`，重读一致 |

**判定**：§9.7 六条判据全部满足，D-5 探针保持 FIXED（未修改断言绕过）；**AC-DATA-03 由「部分通过（D-5 残余）」改为「通过（R4 口径）」**。策略与边界见 `docs/product/m3a-ac-rulings.md` §9.5（文档 Yjs CRDT + 行字段字段级合并 + 同字段到达序后写胜；删除 tombstone 胜出；卡片按时间序；课时时长累加）；不要求版本校验/409 冲突协议（删除场景的 409 除外）、冲突提示 UI 或行历史。

### 12.4 历史遗留项终态

- **O-1（AC-NOTE-06 口径）**：已由 R2 收敛（§12.2）。
- **O-5（上传不接收 `topic_id`）**：已由 PR #37（`dc65841`，DEV-72）与 PR #52（`86ed2cb`，DEV-75）合入 main；`m3a-acceptance.test.ts` 缺口分析（含主题资料路径）用例通过。
- **XFAIL / `it.fails`**：`m3a-acceptance.test.ts` 0 个（13/13 通过）；`e2e-m3b.mjs` 0 XFAIL；`e2e-m3a-defects.mjs` 10/10 FIXED。
- **未变更为通过的非阻塞边界**：U-1（真实 Operator provider 质量与计费）、U-3（真机打印/下载）、U-4（Turn this board into notes / Revision map 打开内容），记录于 §5，不计入 24 条 AC 判定的 unknown=0。

### 12.5 附带观察 F-1：`m3b-acceptance.test.ts` 两条 planner 用例的时区依赖（测试侧，非产品缺陷，非本 PR 改动）

- **现象（verified）**：本机时区 Asia/Shanghai（UTC+8）。本地 00:07（本地日期 2026-12-25，UTC 日期仍为 2026-12-24）运行 `pnpm --filter @bilimind/web test`：`m3b-acceptance.test.ts` 2 条失败——`AC-PLN-02 / PLN-06 study slots and the goal drive the week plan; changing them re-plans the day`（`planned.find(t => t.kind === 'lesson')` 为 undefined）与 `AC-PLN-01 after DELETE /companion/samples, Today builds the new day plan from real data`（`today.plan.tasks.length` 为 0）；同一构建在本地 23:59（UTC 与本地同为 2026-12-24）首次实跑 96/96 通过（当时尚未加入本次 4 条 R4 用例）。
- **定位（verified）**：`apps/web/test/m3b-acceptance.test.ts:132` 的 `day()` 取 `new Date().toISOString().slice(0, 10)`（UTC 日期），而 web host 的 `zoneFor()` 在无保存偏好时回退到 `browserZone()`（本机 Asia/Shanghai，`overlay/shell/src/api/zone.ts:18-25`）。当本地跨过午夜而 UTC 未跨日时，测试请求的 `date=` 是宿主时区的「昨天」，规划器不向过去日期排课。
- **复现（verified）**：`pnpm --filter @bilimind/web exec vitest run test/m3b-acceptance.test.ts`（本机 TZ）→ 2 failed / 18 passed；`TZ=UTC` 同命令 → 20/20 passed；`TZ=UTC pnpm --filter @bilimind/web test` → 7 files · 100 passed。CI（ubuntu / windows runner 为 UTC）不受影响。
- **结论与建议**：测试侧缺陷（DEV-54 的 `m3b-acceptance.test.ts`），**不是产品缺陷**，与 PR #30 改动无关；建议另立 P3 仅测试单（@filter lane）：把 `day()` 改为按宿主时区取日（或测试内固定时区偏好），使本地任意时区、任意时刻可复跑。
