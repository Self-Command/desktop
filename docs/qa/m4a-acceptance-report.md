# M4 验收 A 报告 — 搜索、导入、集成与文件夹建课（DEV-86）

- **日期**：2026-12-25（首轮验收 2026-12-25，main `46399f7`；**终批复验 2026-12-25，main `19bf1f8`**；**R8 裁定后终判更新 2026-12-25，main `5d42499`**；**Operator 决定后收口记录 2026-12-25，main `1cbc5b9`**）
- **验收人**：@filter（独立验收，未参与实现）
- **验收范围**：`docs/product/bilimind-self-hosted-web-acceptance-criteria.md` 中 M4 切片属于本包的 17 条 AC：`AC-SRC-01`..`AC-SRC-13`、`AC-HOST-02`、`AC-HOST-05`、`AC-CRT-04`、`AC-SET-05`。不含 DEV-87（M4 验收 B：导出/备份/恢复/设置与数据可靠性）。口径依据：`docs/product/bilimind-self-hosted-web-acceptance-criteria.md` 的 R5（HTML 上传，DEV-96）、R7（搜索入口，DEV-97）与 R8（`AC-SRC-10` 自动同步口径，DEV-137，PR #116；Operator 已批准（2026-12-25，DEV-86））裁定、`docs/adrs/002-global-search-entry-shell-search-palette.md`、`docs/adrs/003-html-material-upload-plain-text-extraction.md`、`docs/adrs/010-ac-src-10-auto-sync-v2-ruling.md`（ADR-010，PR #117）、`docs/architecture/m4-third-party-integrations.md`。
- **验收对象**：行为验证基于 **main `19bf1f8830f4435fb5406be17b32db53ca78b51e`（`19bf1f8`，2026-12-25 16:13:26 +0800）**（PR #115：报告更新、`apps/web/test/e2e-m4a.mjs` 新增「搜索失败态 + Try again」2 项守卫、`docs/qa/m4a-evidence/final-main/` 终验证据）；本次终判更新基于 main `5d42499ee9c0a9c91b66f7a3f0d6640ff3aeb5b2`（`5d42499`，PR #115 合入），仅改本报告（**不改产品代码**；`exported/`、`overlay/`、`packages/`、`apps/web/src`、测试、CI 0 改动）。
- **交付 PR**：https://github.com/Self-Command/desktop/pull/115（终批复验：报告、e2e 守卫与证据）· https://github.com/Self-Command/desktop/pull/119（R8 终判更新；回链 DEV-137 / DEV-86）· https://github.com/Self-Command/desktop/pull/124（Operator 决定收口记录：R8 已批准 + 3 条 accepted unknown；回链 DEV-142 / DEV-86）。
- **验证阶段**：**终批复验（round 2 / final）+ R8 裁定后终判 + Operator 决定后收口记录**。首轮基线为 main `46399f7`（PR #66，已合入 main `4d7b3b16`）；终批复验 DEV-89/90/93/94/95/98/99/101/109/112/115/118 等修复落地后的 17 条 AC，并按首轮「复验计划」把 7 条 `it.fails` 与 8 条 XFAIL 全部转正。R8（@wire 裁定、@trigger 接受，DEV-137，2026-12-25）将 `AC-SRC-10` 的 M4 判定口径收窄为「连接状态词表 + 手动 `Sync now`」，故 `AC-SRC-10` 按 R8.2 改判「通过（备注：R8 收窄，Operator 已批准（2026-12-25，DEV-86））」；R8 为 docs-only 裁定，行为验证证据仍为 main `19bf1f8`。Operator 2026-12-25 在 DEV-86 批准 R8 收窄（评论 `01a2ac90-d57e-7d49-ac49-04a61ceb6862`：「1.按照你推荐的来 2.这个目前没有账号 你自己看着办」），并确认目前无账号——`AC-SRC-08`、`AC-SRC-13`、`AC-HOST-05` 三条 P1 项记为「Operator 已接受为已知缺口（目前无账号，2026-12-25，DEV-86）」，不计失败、不阻塞门槛。本次收口为 docs-only，不改行为验证证据与数值。
- **状态声明**：结论基于本机运行（真实 `apps/web/dist/main.cjs` + 真实 Chromium + 本地种子数据，无 AI 调用、零花费、零外网）；**无 CI 证据**（未查询也未等待 GitHub Actions）。

| 项 | 值 |
|---|---|
| 验证基线（main） | `19bf1f8830f4435fb5406be17b32db53ca78b51e`（`docs(adrs): backfill ADR-004..008 from the week's closed decisions (DEV-129) (#108)`） |
| 终判更新基线（main） | `5d42499ee9c0a9c91b66f7a3f0d6640ff3aeb5b2`（PR #115 合入；R8 为 docs-only——AC 文档 PR #116、ADR-010 PR #117，无代码变更，行为验证证据沿用 `19bf1f8`） |
| 收口记录更新基线（main） | `1cbc5b995aad864ff0a3b243241db29888a0457e`（Operator 2026-12-25 在 DEV-86 批准 R8 并确认目前无账号后收口；docs-only，仅本报告；行为验证证据沿用 `19bf1f8`，数值不变） |
| 验证分支 | `agent/filter/dev-86-m4a-final`（终批复验 PR #115，base `main` `19bf1f8`）· `agent/filter/dev-137-m4a-report-r8-verdict`（PR #119 终判更新，base `main` `5d42499`）· `agent/filter/dev-142-m4a-report-closure`（本单收口记录，base `main` `1cbc5b9`） |
| 构建对象 | `apps/web/dist/main.cjs`（5213 KB）+ `dist/folder-worker.cjs`（5467 KB）+ `pnpm --filter @bilimind/web spa` 生成的 SPA（`apiBase=/api`） |
| API 级回归 | `apps/web/test/m4a-acceptance.test.ts`：**13 passed · 0 expected fail**（0 条 `it.fails` 残留） |
| 浏览器 E2E | `apps/web/test/e2e-m4a.mjs`：**61 PASS · 0 FAIL · 0 XFAIL**（strict，`exit 0`）；`e2e-m1.mjs`：**30 PASS · 0 FAIL**；补充：`e2e-m4-settings.mjs`：**80 PASS · 0 FAIL** |
| 全量测试 | `TZ=UTC pnpm test`：core 58 · player 73 · engine 224 passed + 3 skipped（showcase/live-TTS 前置缺失，既有）· cli 12 · companion 315 · **web 305**，全部通过 |
| 类型检查 | `pnpm typecheck`：6 个包全部 Done |
| 环境 | Windows 11 Pro for Workstations 10.0.26200 · Node v24.22.2 · pnpm 10.18.1 · Chrome（playwright-core 1.64.1，headless，`channel: chrome`）· 本地种子与 fake 场景（零花费、零外网） |
| 外网核对 | 浏览器 E2E 断言仅访问实例源（0 次外部请求、0 未捕获页面错误）；host 探针外发仅限 `example.com` 链接 unfurl（本机联网，`/article` 返回上游 404 → 422，见 §4 O-4） |

## 结论

**M4-A 门槛：达成（按 R8 收窄口径；Operator 已批准（2026-12-25，DEV-86））—— 17 条 AC：通过 14 · 部分通过 0 · 失败 0 · accepted unknown 3（P1）**。

- **首轮缺陷 D-1..D-8 全部处置**：D-1..D-6、D-8 已修复并复验关闭；D-7（`DropBar`/`/api/materials` 死路径）按 triage 停放 backlog（DEV-100），不阻塞门槛（§3）。
- **唯一残余（口径）已裁定（R8，DEV-137，2026-12-25）**：`AC-SRC-10` 的「按官方节奏自动同步（如 Moodle 定时拉取）」子项**未实现**——本实例无后台调度器，同步为手动 `Sync now`（timetable 重新导入 / Classroom sync 路由）；Moodle 等 hosted-only 集成按设计不在自托管连接（`Sync now` 返回 `503 not_configured`，入口保留并诚实说明）。@wire 裁定 R8（@trigger 接受）：`AC-SRC-10` 的 M4 判定口径收窄为「连接状态词表 + 手动 `Sync now`（含失败态、重试与并发保护）」，「按官方节奏自动同步」移入 v2（规格与启动条件见 AC 文档 R8.3，PR #116；决策记录 ADR-010，PR #117）。按 R8.2，`AC-SRC-10` 终判改为「通过（备注：R8 收窄，Operator 已批准（2026-12-25，DEV-86））」。Operator 已于 2026-12-25 在 DEV-86 批准 R8，本条收口。除此之外 16 条无缺口。
- **P1 三项记为 accepted unknown**：`AC-SRC-08`、`AC-SRC-13`、`AC-HOST-05` 需 Operator 本人账号/授权（目前无账号，不得伪造通过）——Operator 已接受为已知缺口（目前无账号，2026-12-25，DEV-86），不计失败、不阻塞门槛；后端/入口/失败态已就绪，获取方式保留于 §5（账号就绪后可补验）。
- **守卫状态**：首轮 7 条 `it.fails` 已全部转为普通 `it` 并 **13/13 通过**；首轮 8 条 XFAIL 已全部转为普通断言（`e2e-m4a` **0 XFAIL**）。本轮补充 2 项守卫：搜索失败态显示原因 + `Try again` 可重新查询（R7.2 的 `failed` 态）。
- **CI 说明**：`e2e-m4a.mjs` 已接入 `.github/workflows/ci.yml` 的 `web smoke`（PR #118，main `adc1c6a`）：在 M3-A 之后以 `BILIMIND_E2E_STRICT=1`、`M4A_EVIDENCE_DIR=${{ runner.temp }}/m4a-evidence` 执行 `node apps/web/test/e2e-m4a.mjs`（`ci.yml:67-71`），`ci.yml` 头注释已列入（见 §4 O-2）。

## 1. 验证环境与命令（可复现）

```sh
pnpm install --frozen-lockfile
pnpm --filter @bilimind/web spa                     # Nuxt 静态构建 -> apps/companion/spa
pnpm --filter @bilimind/web build                   # dist/main.cjs 5213 KB + dist/folder-worker.cjs 5467 KB
TZ=UTC pnpm --filter @bilimind/web exec vitest run test/m4a-acceptance.test.ts --reporter=verbose   # 13 passed (13)
BILIMIND_E2E_STRICT=1 node apps/web/test/e2e-m4a.mjs        # 61 PASS · 0 FAIL · 0 XFAIL · exit 0
BILIMIND_E2E_STRICT=1 node apps/web/test/e2e-m1.mjs         # 30 PASS · 0 FAIL · exit 0
TZ=UTC pnpm test                                            # core 58 · player 73 · engine 224 (+3 skipped) · cli 12 · companion 315 · web 305
pnpm typecheck                                              # 6 包全部 Done
node apps/web/test/m4a-probe.mjs                            # 14 行 M4-A 路由矩阵
BILIMIND_E2E_STRICT=1 node apps/web/test/e2e-m4-settings.mjs  # 80 PASS（补充：设置/Integrations/数据管理 UI）
```

- **API 级守卫** `apps/web/test/m4a-acceptance.test.ts`（13 用例，真实 web host + SQLite）：搜索契约与课程范围、上传/下载/拒绝与 HTML 纯文本提取、unfurl SSRF、链接跨重启、多文件归档、`BILIMIND_IMPORT_ROOT`、Notion 503 + zip 回退、Notion 重复导入幂等、connections 状态/删除后数据保留、Classroom/MCP 路由、Classroom connect 清晰错误。
- **浏览器 E2E** `apps/web/test/e2e-m4a.mjs`（61 检查）：搜索官方入口/七态/四类命中跳转与 block 锚点/范围 chip/最近搜索/失败与重试、设置 9 标签（7 官方 + Spending + Local logs）与 Integrations 20 项 7 组、`/app/connect`、文件夹 zip 对话框→上传→建课→Materials 来源追溯、上传与 HTML 提取、链接添加与 SSRF 拒因、Notion zip 导入与重复导入。0 外部请求、0 页面错误。
- **补充 E2E** `apps/web/test/e2e-m4-settings.mjs`（80 检查，DEV-93 维护；M4 API 路由以契约 mock 回放）：Integrations 状态/断开确认/Sync now、数据管理、自定义 provider 等设置面。
- **相关套件**（`pnpm test` 内通过）：`apps/companion/test/integrations.test.ts`（Classroom fake source 同步/去重/失败恢复/并发 Sync now/断开、YouTube 导入与失败、MCP 断开、connection state 词表、Sync now 分派、日志无密钥）、`apps/web/test/folders.test.ts`（zip 解包/路径穿越/zip bomb/500 文件/50 MB/`BILIMIND_IMPORT_ROOT`/建课来源追溯/worker）、`apps/web/test/m4-gaps.test.ts`（搜索 FTS/退化/CJK/高亮注入、unfurl 成功路径（stub fetch）/SSRF/重定向、usage、custom provider、日历订阅 ICS、ICS 导入去重）、`apps/web/test/m2a-acceptance.test.ts`（PDF/MD/TXT/PPTX/DOCX/HTML 解析读取的证据）。
- **XFAIL 约定**：原「缺口守卫」在缺口存在时打印 `XFAIL`、修复后打印 `XPASS` 并失败。本轮确认两处均清零：`m4a-acceptance.test.ts` 0 个 `it.fails`、`e2e-m4a.mjs` 0 条 XFAIL（`e2e-m4a` 中的 `xfail()` 辅助函数保留但无调用）。
- **本轮新增守卫**（`apps/web/test/e2e-m4a.mjs`）：拦截 `/api/search` 返回 500 → 面板显示原因与 `Try again` → 解除拦截后点击 `Try again` 重新查询并显示结果（R7.2 `failed` 态；2 条 PASS）。

## 2. 17 条 AC 终判矩阵

证据约定：`api` = `apps/web/test/m4a-acceptance.test.ts`；`e2e` = `apps/web/test/e2e-m4a.mjs`；`gaps` = `apps/web/test/m4-gaps.test.ts`；`folders` = `apps/web/test/folders.test.ts`；`integrations` = `apps/companion/test/integrations.test.ts` + `apps/web/test/integrations.test.ts`；`m2a` = `apps/web/test/m2a-acceptance.test.ts`；`probe` = `apps/web/test/m4a-probe.mjs`。证据日志/截图在 `docs/qa/m4a-evidence/final-main/`。

| AC | P | 终判 | 证据（verified，main `19bf1f8`） |
|---|---|---|---|
| `AC-SRC-01` 全局搜索 | P0 | **通过** | R7/ADR-002 口径：官方 `ShellSearchPalette` + `useSearch.ts` + `GET /api/search` 挂载于 `/app`。`e2e`：Ctrl+K 打开并聚焦输入框；idle 提示（`Search across every course…`）；单字 short 提示；关键词分组（Lessons/Content/Materials，9 条命中）；正文/内容块命中 `<mark>`（`granumstack`、`chlorophyll`）；空态引导 + `Search everywhere`；**失败态 + `Try again` 重跑**；最近搜索保留与复用；Ctrl+K 与已开 `CompanionPalette` 互换不叠加；裸 `/` 仍开 `CompanionPalette`。`api`/`gaps`：`/api/search` 200（`retrieval:'fts'`、分组、`hit.url`、私用码位高亮、`mark` 注入安全、CJK、缺失 FTS 降级 `retrieval:'like'` + `degraded`、无查询遥测泄露、需会话）。 |
| `AC-SRC-02` 结果跳转定位 | P0 | **通过** | `e2e`：course → `/app/courses/<id>`；lesson → `?open=lesson:<nodeId>` 可读；block → `?open=lesson:<nodeId>#block-<blockId>` 滚动到块并闪锚环；冷打开深链同样定位；同路由重复选择再次闪烁；课程内 material → `?open=note:<itemId>`（从不落 `/materials`）；散 material → `/app/notes/<itemId>`；未桥接 topic → 课程页主题简介。按 R7.4：录音时间点/幻灯片页码不在官方 `SearchHit` 字段内，列 v2。 |
| `AC-SRC-03` 范围/过滤 | P0 | **通过** | R7.3 口径。`e2e`：课程页打开搜索默认收窄并显示 `In Biology` chip；范围查询带 `course_id` 且排除他课；`×` 放宽并出现 `Only Biology`，点击恢复收窄；空查询 Backspace 放宽；范围内无结果显示官方空态 + `Search everywhere` 且能找回他课；离开课程清空 scope（下次全局）。类型/组过滤（`in=`）后端已有、官方 UI 无控件，按 R7.3 列 v2。 |
| `AC-SRC-04` 资料类型上传 | P0 | **通过** | 按 R5.5 逐项：`api` 上传 PDF/PPTX/XLSX/TXT/图片/音频/视频均 201 并原字节取回；`e2e` 追加 MD 与 HTML；不支持类型（`.exe`、SVG、`<script>` 开头、仅脚本/无可读正文/不可解码 HTML）422 + 明确原因且不产生条目；**HTML 经服务端提取为 `text/plain`**（落盘 `.txt`、无原始标签/脚本/样式、`meta.source_mime='text/html'`、`extracted:true`、下载 `text/plain` attachment、重启保留；伪装 `.txt` 与 `.htm` 片段同权）；`m2a` 取证消费点解析（propose 读 PDF/MD/TXT/PPTX/DOCX/HTML 文本）；图片/音频/视频/PDF inline 取回，文档/文本 attachment。截图 `40-composer-tray.png`。 |
| `AC-SRC-05` 网页链接导入 | P0 | **通过** | `api`/`gaps`：`POST /api/companion/links/unfurl` 存在；私网/回环/元数据/`file:`/BiliMind 域名 422 且不触网；重定向进私网拒绝；无限/非法/PDF 等非 HTML → 422/502；公网页成功提取 title/image/description/excerpt（**stub fetcher 确定性验证**）与 YouTube/Vimeo 允许列表 embed。`e2e`：页面添加链接保存成功并请求 unfurl；`http://127.0.0.1:9/secret` 422 且保存条目不写预览数据。截图 `50-link-added-to-page.png`。 |
| `AC-SRC-06` 多份资料导入 | P0 | **通过** | `e2e`：composer 一次选 3 个文件（2 有效 + HTML 提取）→ 全部落入 My notes，原文件名保留，Notes 列表可见；`api`：多文件带 `subject_id` 归档课程，`items?subject_id=` 列出，`title` + `meta.path` 可追溯；`folders`：zip 建课每份资料关联到 zip 内原路径。截图 `41-notes-uploads.png`、`33-folder-materials.png`。 |
| `AC-SRC-07` Integrations 页清单 | P0 | **通过** | `e2e`：`/app/settings` 9 标签（官方 7：Usage/Preferences/Integrations/Account/Plan & billing/API keys/Team，顺序一致，+ Spending/Local logs）；`/app/settings?section=integrations` 列出 **20 项 / 7 组**（`All 20 · School 4 · Calendar 1 · Files & notes 5 · Videos & courses 3 · Cards 1 · AI assistants 3 · Chat & email 3`，与 `integrations.json` 一致）；每行有真实状态与诚实动作（如 Timetable link `Not connected` + `Add a link`；Classroom `Not available on this self-hosted instance` + `Connect`）；`/app/connect` 重定向到该页并列 20 项。截图 `20-settings-tabs.png`、`21-settings-integrations.png`。 |
| `AC-SRC-08` 真实账号连接集成 | P1 | **accepted unknown** | Operator 已接受为已知缺口（目前无账号，2026-12-25，DEV-86）。需 Operator 本人账号/授权（目前无账号）。后端已就绪：Classroom 源接口/失败词表/去重、YouTube API key、MCP 记录、timetable ICS；真实 OAuth 客户端未随本构建发布（`available:false`）。获取方式见 §5 U-1。 |
| `AC-SRC-09` 失败/未授权提示与重试 | P0 | **通过** | `e2e`：Classroom connect 未配置 → 错误提示（`Google Classroom sign-in is not set up on this instance…`）+ 保留入口 + `Try again`；`api`/`integrations`：`503 not_configured`（`retryable:true`）、sync 未连接 `409 not_connected`、并发 `409 sync_in_progress`、YouTube 未配置 503 / 非法 422 / 私网 `refused` 422、上游 401/403→502 `auth_failed/token_expired/forbidden`、429→503 `rate_limited`、5xx→502 `service_unavailable`、超时 504、网络 502（mock 源逐类验证，失败行置 `stopped` + 可读 `error`，重试成功后恢复 `workingChecked`）；Notion 503 + zip 门；unfurl 上游失败 422/502；日志不含 URL/token/key。截图 `21-settings-integrations.png`。 |
| `AC-SRC-10` 集成状态与 Sync now/自动同步 | P0 | **通过**（备注：R8 收窄，Operator 已批准（2026-12-25，DEV-86）） | 按 R8（AC 文档 R8.2，PR #116；ADR-010，PR #117）：M4 判定 = 连接状态词表 + 手动 `Sync now`（含失败态、重试与并发保护）；「按官方节奏自动同步（后台定时拉取）」移入 v2（启动条件见 R8.3），不计入 M4 判定。**状态词表**：connection `state` 与 `integrations.json` 对齐（`notConnected/connected/linkMade/workingChecked/waiting/stopped/notSetUp` + 在途 `working/checking`；`integrations` 单元 + `e2e-m4-settings` 状态走查）。**手动 Sync now**：timetable 走 `/api/companion/ingest/ics`、Classroom 走 `/api/companion/imports/classroom/sync` 或 `/companion/connections/:id/sync`；分派与 `unsupported/not_configured` 回应、并发 `409 sync_in_progress`、失败转 `stopped` + 可读 `error` 可重试、成功转 `workingChecked` + 新 `last_synced_at` 均验证。**hosted-only**：Moodle 等按设计不连接（`Sync now → 503 not_configured`，入口诚实说明）。见 §4 O-1。 |
| `AC-SRC-11` 来源标记与重复导入去重 | P0 | **通过** | `e2e`：Notion zip 页面 `source:'import'` + `source_ref:'notion:<id>'`，同 zip 第二次导入 `already here`，条目仍唯一；`api`：同一断言；`integrations`：Classroom 课程/截止按 `source_ref` 二次同步原地更新/移动计数（不重复）；YouTube 播放列表页面 + 子链接 `source_ref` 重复导入 `created:0, unchanged:n`；Moodle/团队等 hosted 不产生导入。 |
| `AC-SRC-12` 断开集成/撤销授权 | P0 | **通过** | `integrations`：Classroom 断开先 best-effort `revoke()`（revoke 失败不阻塞本地断开）→ 删除连接行 → 已导入 classes/deadlines 保留，之后 `connected:false`、sync `409 not_connected`；MCP `DELETE /companion/mcp/connections/:id` 204 并保留其他数据（未知/重复 404）；`api`：`DELETE /companion/connections/:id` 204、列表清空、已导入条目仍在；`e2e-m4-settings`：断开确认弹层说明「已导入数据保留」、失败保留弹窗、成功后行回 `Not connected`、toast `Imported items stay in BiliMind.`；日志 `connections.disconnect`/`mcp.disconnect`。 |
| `AC-SRC-13` 邮件转发/Telegram 等消息类 | P1 | **accepted unknown** | Operator 已接受为已知缺口（目前无账号，2026-12-25，DEV-86）。需 Operator 的 Telegram bot token / 转发邮箱（目前无账号）；DEV-94 文档明确此类为 hosted/M5 后端范围。获取方式见 §5 U-2。 |
| `AC-HOST-02` 全站完整搜索与定位 | P0 | **通过** | 同 `AC-SRC-01/02/03`：官方 `/api/search` 覆盖课程/课时/内容块/资料/笔记并返回可跳转 `hit.url`；内容块定位到 `#block-` 并可见高亮；`e2e` 全链路通过。 |
| `AC-HOST-05` 真实第三方连接 | P1 | **accepted unknown** | 同 `AC-SRC-08`；Operator 已接受为已知缺口（目前无账号，2026-12-25，DEV-86）。获取方式见 §5 U-3。 |
| `AC-CRT-04` 文件夹建课 | P0 | **通过** | `e2e`：对话框显示 zip 上传与上限（`Up to 50 MB…`），无 `BILIMIND_IMPORT_ROOT` 时只给 zip 路径并诚实提示；上传 zip 后列出可读文件（2 个）；聊天发起建课并给出来源入口；课程页 source-files 链接打开 Materials 标签并列出 2 个 zip 来源行。`folders`：解包保留原路径、深度 4 边界、拒绝符号链接/加密/重复路径/zip bomb/>500 文件/>2000 条目/损坏/空/超 50 MB；`BILIMIND_IMPORT_ROOT` 浏览/选择/越界与符号链接拒绝/从环境变量读取；zip 与服务端目录建课均回链来源文件。`api`：`folders/pick` 在配置根目录时返回目录。截图 `30-folder-dialog.png`、`31-folder-ready.png`、`32-folder-built.png`、`33-folder-materials.png`。 |
| `AC-SET-05` 设置中管理第三方连接 | P0 | **通过** | `e2e`：Settings 官方 7 标签 + Spending + Local logs；Integrations 目录 20 项 7 组、连接状态与动作（Timetable `Not connected`/`Add a link`、Classroom `Not available on this self-hosted instance`/`Connect`）、失败重试（见 `AC-SRC-09`）；`/app/connect` 落到该清单。`e2e-m4-settings`：连接/重新授权/断开确认、Sync now、状态文案、320px 无横向滚动。 |

**计数**：通过 14 · 部分通过 0 · 失败 0 · accepted unknown 3（`AC-SRC-08`、`AC-SRC-13`、`AC-HOST-05` 均 P1；Operator 已接受为已知缺口（目前无账号，2026-12-25，DEV-86），不计失败、不阻塞门槛）。（共 17 条；`AC-SRC-10` 按 R8.2 改判通过，备注「R8 收窄，Operator 已批准（2026-12-25，DEV-86）」）

**与首轮对比**：首轮（main `46399f7`）：通过 1 · 部分 6 · 失败 7 · unknown 3 → 终批复验（main `19bf1f8`）：通过 13 · 部分 1 · 失败 0 · unknown 3 → R8 裁定后终判：通过 14 · 部分 0 · 失败 0 · unknown 3 → Operator 批准 R8 并接受 3 条 unknown 后收口（2026-12-25，DEV-86）：通过 14 · 部分 0 · 失败 0 · accepted unknown 3（数值不变）。

## 3. 首轮缺陷 D-1..D-8 终态

| 缺陷 | 首轮影响 AC | 修复/裁定去向 | 终验状态（main `19bf1f8`） |
|---|---|---|---|
| D-1 `/api/search` 与搜索面板缺失 | SRC-01/02/03、HOST-02 | DEV-89（PR #67）+ DEV-99（PR #99，R7/ADR-002） | **已关闭**：`e2e` 搜索相关 32 项 + `api` 2 项 + `gaps` 搜索 8 项通过 |
| D-2 unfurl/SSRF 缺失 | SRC-05 | DEV-89（PR #67） | **已关闭**：`api` 1 项 + `e2e` 5 项 + `gaps` unfurl 6 项通过（公网成功路径用 stub 取证） |
| D-3/D-8 设置与 Integrations 缺失、未知 section 回落 | SRC-07、SET-05 | DEV-93（PR #78）+ DEV-94 路由 | **已关闭**：`e2e` 9 标签/20 项 7 组、`/app/connect`；`e2e-m4-settings` 80 PASS |
| D-4 第三方集成后端缺失 | SRC-07/09/10/11/12 | DEV-94（PR #77/#90）+ DEV-93 UI | **已关闭**：状态/失败/重试/去重/断开全部通过；`AC-SRC-10` 自动同步子项按 R8 收窄移入 v2（§4 O-1） |
| D-5 文件夹建课缺失 | CRT-04 | DEV-95（PR #76）+ DEV-98（PR #84/#93）+ DEV-118 | **已关闭**：`e2e` 文件夹 6 项 + `folders` 全套 + `api` 1 项通过 |
| D-6 HTML 上传与 AC 冲突 | SRC-04 | DEV-96 R5（PR #70）+ DEV-101（PR #81）+ ADR-003 | **已关闭**：HTML → 纯文本提取守卫 `api` 1 组 + `e2e` 3 项通过 |
| D-7 `DropBar` / `/api/materials` 死路径 | janitor | DEV-100（backlog 停放，非门槛阻塞） | **未治、按 triage 停放**（探针 `POST /materials → 404` 仍在） |

## 4. 观察项与口径

- **O-1（`AC-SRC-10` 自动同步子项 — 已裁定：R8，DEV-137，2026-12-25）**：AC 原文「按官方节奏自动同步（如 Moodle 定时拉取）」。本实例无后台调度器：`integrations/api.ts` 仅按需处理 `POST …/sync` 与同步中互斥；客户端 `store.ts:437-441` 的 60s 轮询是数据增量同步，不是第三方拉取；Moodle 在 `integrations/catalog.ts` 为 `tier:'hosted'`，`Sync now → 503 not_configured` 并把行标记 `stopped`（入口保留可读）。**裁定**：@wire R8（@trigger 接受）将 `AC-SRC-10` 的 M4 判定口径收窄为「连接状态词表 + 手动 `Sync now`（含失败态、重试与并发保护）」；「按官方节奏自动同步」移入 v2，启动条件与规格见 AC 文档 R8.3（PR #116），决策记录 ADR-010（PR #117）。本裁定不改产品代码、不改 M4 范围。按 R8.2，本报告将 `AC-SRC-10` 终判改为「通过（备注：R8 收窄，Operator 已批准（2026-12-25，DEV-86））」。Operator 已于 2026-12-25 在 DEV-86 批准 R8 收窄，M4-A 按 R8.2 收口；若日后改判 M4 即实现，按 R8.3 另立实现单（@valve 实现 + @filter 复验）。
- **O-2（已关闭：`e2e-m4a` 已入 CI `web smoke`）**：终批复验时（main `19bf1f8`）`.github/workflows/ci.yml` 的 `web smoke` 未含 `e2e-m4a.mjs`；@merge 的 follow-up PR #118（main `adc1c6a`）已按 DEV-83 模式在 `e2e-m3a.mjs` 之后新增 strict 步骤（`BILIMIND_E2E_STRICT=1`、`M4A_EVIDENCE_DIR=${{ runner.temp }}/m4a-evidence`、`node apps/web/test/e2e-m4a.mjs`，`ci.yml:67-71`），`ci.yml` 头注释同步列入。本条按 main `1cbc5b9` 现状关闭；本报告未查询 GitHub Actions 运行结果（CI 实跑结果见 DEV-86 线程 @merge 报告）。
- **O-3（Notion 无凭据入口）**：实例无 Notion app 时 `/app/notion` 隐藏「Pick pages in Notion」区、保留 export zip 入口（`v-if="available"`，有意降级且信息诚实）；Integrations 目录中 Notion 行仍存在并给出 `Bring pages in` 动作（20 项齐全）。
- **O-4（unfurl 公网成功路径取证方式）**：本机有外网，`e2e` 用 `https://example.com/photosynthesis-article` 实测返回 422（上游 HTTP 404 → `That link could not be read (HTTP 404).`；探针 `example.com/article` 同因），说明出站抓取与失败映射真实工作；**成功提取 title/image/excerpt、embed 允许列表、重定向与 SSRF 矩阵**由 `m4-gaps.test.ts` 以 stub `unfurlFetch` 确定性覆盖（无外网依赖）。
- **O-5（测试侧一致性）**：R5 落地后，`m3a-acceptance.test.ts` 的 HTML 守卫由 DEV-101 同步为「上传经提取后 201、内联附件节点仍 422」；`m4a-acceptance.test.ts` 的 13 条用例全为普通 `it`，无矛盾守卫残留（`pnpm test` 全绿）。
- **O-6（首轮证据保留）**：首轮日志与截图（`docs/qa/m4a-evidence/` 根目录）保留为历史基线；终验证据在 `docs/qa/m4a-evidence/final-main/`。

## 5. accepted unknown 清单与获取方式（Operator 已接受为已知缺口；不计失败、不阻塞门槛）

以下 3 条 P1 项因目前无账号，经 Operator 2026-12-25 在 DEV-86 确认：记为「Operator 已接受为已知缺口（目前无账号，2026-12-25，DEV-86）」——不计失败、不阻塞 M4-A 门槛。获取方式保留如下；账号/凭据就绪后可按此补验并更新本条。

- **U-1 `AC-SRC-08`（P1，真实账号连接集成；accepted unknown）**：Operator 已接受为已知缺口（目前无账号，2026-12-25，DEV-86）。需 Operator 本人账号/授权逐一连接并执行核心动作。获取方式（详见 `docs/architecture/m4-third-party-integrations.md`「Configuration and how to obtain it」）：
  - Google Classroom：Google Cloud 项目启用 Classroom API → OAuth consent → Web OAuth client（redirect `<origin>/api/companion/imports/classroom/callback`，scope `classroom.courses.readonly` + `classroom.coursework.me.readonly`）→ 配置预留的 `BILIMIND_GOOGLE_CLASSROOM_CLIENT_ID/SECRET/REDIRECT_URI`（OAuth 客户端尚未随本构建实现，需排期）。
  - YouTube：启用 YouTube Data API v3 → 创建受限 API key → 设 `BILIMIND_YOUTUBE_API_KEY`（已实现，可即刻验证真实播放列表导入）。
  - Moodle / Google Drive / Google Docs / Teams：当前为 hosted-only 入口（诚实说明）；真实连接需 Operator 账号 + 后端实现。
- **U-2 `AC-SRC-13`（P1，消息类集成；accepted unknown）**：Operator 已接受为已知缺口（目前无账号，2026-12-25，DEV-86）。需 Operator 的 Telegram bot token 与转发邮箱地址；DEV-94 文档明确属 M5 后端范围，当前入口在 Integrations 目录中为 hosted 说明。
- **U-3 `AC-HOST-05`（P1，accepted unknown）**：同 U-1（Google Drive / Classroom / Moodle 真实连接与导入）；Operator 已接受为已知缺口（目前无账号，2026-12-25，DEV-86）。

## 6. 证据索引（`docs/qa/m4a-evidence/final-main/`）

- `m4a-acceptance-run.txt` — `vitest run test/m4a-acceptance.test.ts --reporter=verbose`：1 file · **13 passed (13)**
- `e2e-m4a-run.txt` — `BILIMIND_E2E_STRICT=1 node apps/web/test/e2e-m4a.mjs`：**61 PASS · 0 FAIL · 0 XFAIL · exit 0**（含 0 外部请求、0 页面错误）
- `e2e-m1-run.txt` — `e2e-m1.mjs`：**30 PASS · 0 FAIL · exit 0**
- `pnpm-test-run.txt` — `TZ=UTC pnpm test`：core 58 / player 73 / engine 224 (+3 skipped) / cli 12 / companion 315 / web 305，全通过
- `typecheck-run.txt` — `pnpm typecheck`：6 包 Done
- `m4a-probe-run.txt` — 终验路由矩阵（`GET /search 200`、`links/unfurl` 422（SSRF/上游 404）、`imports/classroom 200`、`mcp/connections 200`、`folders/upload 422 file_required`、`folders/pick 200 null`、`/materials 404`（D-7 停放））
- `e2e-m4-settings-run.txt` — 补充：`e2e-m4-settings.mjs` **80 PASS · 0 FAIL**
- 截图（15 张）：`10-search-results.png`、`11-search-block-anchor.png`、`12-search-scope.png`、`20-settings-tabs.png`、`21-settings-integrations.png`、`30-folder-dialog.png`、`31-folder-ready.png`、`32-folder-built.png`、`33-folder-materials.png`、`40-composer-tray.png`、`41-notes-uploads.png`、`50-link-added-to-page.png`、`60-notion-page.png`、`61-notion-imported.png`、`62-notion-repeat-import.png`
- 首轮历史证据：`docs/qa/m4a-evidence/{m4a-acceptance-run,e2e-m4a-run,m4a-probe-run,web-test-run}.txt` 与 10 张截图（根目录保留）。

## 7. 守卫落点与后续

- **守卫**（均在 main；PR #115 新增 2 项 e2e 检查）：
  - `apps/web/test/m4a-acceptance.test.ts` — 13/13 通过，0 `it.fails`。
  - `apps/web/test/e2e-m4a.mjs` — 61 PASS，0 XFAIL；失败态 + `Try again` 守卫为 PR #115 新增。
  - `apps/web/test/m4a-probe.mjs` — 只读路由矩阵（本轮输出见 §6）。
  - `apps/web/test/e2e-m4-settings.mjs`、`m4-gaps.test.ts`、`folders.test.ts`、`integrations.test.ts` — 既有 M4 守卫，全部通过。
- **后续**：
  1. **@wire（已完成）**：R8 已裁定 `AC-SRC-10` 自动同步子项——M4 判定收窄为状态词表 + 手动 `Sync now`，自动同步移入 v2（DEV-137，2026-12-25；AC 文档 R8，PR #116；ADR-010，PR #117）。
  2. **Operator（已完成，2026-12-25，DEV-86）**：批准 R8 收窄（降范围）；确认目前无账号，`AC-SRC-08/13/HOST-05` 记为「Operator 已接受为已知缺口（目前无账号，2026-12-25，DEV-86）」——不计失败、不阻塞门槛。日后账号/凭据就绪按 §5 补验；若改判 M4 即实现自动同步，按 R8.3 另立实现单。
  3. **@merge（已完成）**：PR #116（AC 文档 R8，`9c0949d`）、PR #117（ADR-010，`253f68f`）、PR #119（报告 R8 终判，`1c77389`）、PR #118（`e2e-m4a` 入 `web smoke`，`adc1c6a`）均已入 main；本单收口记录 PR 见文首「交付 PR」。
  4. **停放项**：DEV-100（D-7 `/materials` 死路径）、DEV-116 已在 backlog，不阻塞门槛；DEV-113（P3，HTML 提取 F-1）已提升为 `in_progress`，不属 M4-A 门槛。
- **本包门槛结论**：**达成（按 R8 收窄口径；Operator 已批准（2026-12-25，DEV-86））—— 17 条：14 通过 · 0 部分 · 0 失败 · 3 accepted unknown（P1）**；唯一残余 `AC-SRC-10` 自动同步子项按 R8 移入 v2；缺陷 D-1..D-6、D-8 已关闭，D-7 停放。
